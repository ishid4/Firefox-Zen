// Firefox-Zen Performance: reads a heap snapshot of the main process off the
// main thread (JS/firefox-zen-performance.sys.mjs, measureScripts).
//
// Gets { path, prefixes } and answers, per script file whose URL starts with
// one of the prefixes (Firefox-Zen's scripts, the mods folder):
// - code: the bytes of its compiled functions (a census by filename);
// - held: everything its functions alone keep alive: their code, closures
//   and the data in them. Retained sizes in the dominator tree: a function
//   of the file whose dominators are none of the file's counts with all it
//   dominates, so nothing is counted twice.
// and heap: the size of the whole snapshot, for scale.
//
// { op: "profile", gz, pids, extensions }: a recording of Firefox's profiler
// (gzipped Gecko profile), summed over the threads of the given processes:
// how much CPU time they used, on what kind of work and in whose scripts.
// Each sample counts the CPU time its thread used since the one before
// (threadCPUDelta); without it, the time between samples.
// Not a .uc.js or .sys.mjs, so the loader doesn't run it.

"use strict";

onmessage = e => {
  if (e.data?.op === "profile") {
    summarizeProfile(e.data).then(postMessage, err => postMessage({ error: String(err?.message || err) }));
    return;
  }
  measureHeap(e);
};

// Gecko's categories, in plain words.
const KIND = {
  JavaScript: "Running scripts",
  Layout: "Styles & layout",
  "GC / CC": "Cleaning up memory",
  Graphics: "Drawing",
  DOM: "Page content",
  Network: "Network",
  Media: "Video & audio",
};

async function summarizeProfile({ gz, pids, extensions }) {
  const stream = new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip"));
  const profile = JSON.parse(await new Response(stream).text());
  const want = new Set(pids.map(String));
  const kinds = new Map();
  const scripts = new Map();
  let busy = 0;
  let threads = 0;
  let interval = profile.meta?.interval || 1;

  const scriptOf = location => {
    const m = /(?:^|\()((?:https?|moz-extension|chrome|resource|moz-src|file):\/\/[^\s()]+?)(?::\d+){1,2}\)?(?:\[\d+\])?$/.exec(location);
    if (!m) {
      return null;
    }
    let url;
    try {
      url = new URL(m[1]);
    } catch {
      return null;
    }
    if (url.protocol === "moz-extension:") {
      const name = extensions[url.host] || "An extension";
      return { key: `ext:${name}`, label: name, kind: "extension" };
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return { key: "firefox", label: "Firefox's own scripts", kind: "firefox" };
    }
    // "…/base.js" → base.js; a bundle address without a file name ("…/m=kevlar_base_module")
    // → "youtube.com script".
    let file = url.pathname.split("/").filter(Boolean).pop() || "";
    try {
      file = decodeURIComponent(file);
    } catch {}
    const host = url.host.replace(/^www\./, "");
    const label = /^[\w.-]+\.(m?js|wasm|html?)$/i.test(file) ? file : `${host} script`;
    return { key: `${url.host}|${label}`, label, host: url.host, kind: "site" };
  };

  // The CPU time unit, to milliseconds; null when it isn't time (CPU cycles).
  const PER_MS = { ns: 1e-6, "µs": 1e-3, us: 1e-3, ms: 1 };
  const thread = (th, categories, cpuUnit) => {
    // The profiler's own thread isn't the site's work.
    if (!want.has(String(th.pid)) || th.name === "ProfilerChild") {
      return;
    }
    threads++;
    const strings = th.stringTable ?? th.stringArray ?? [];
    const f = th.frameTable;
    const fLoc = f.schema.location;
    const fCat = f.schema.category;
    const st = th.stackTable;
    const sPrefix = st.schema.prefix;
    const sFrame = st.schema.frame;
    // Per stack: its category and its innermost script, inherited from the
    // caller when the frame itself has none.
    const frameScript = new Map();
    const scriptOfFrame = i => {
      if (!frameScript.has(i)) {
        frameScript.set(i, scriptOf(String(strings[f.data[i][fLoc]] ?? "")));
      }
      return frameScript.get(i);
    };
    const n = st.data.length;
    const cat = new Array(n);
    const scr = new Array(n);
    const resolve = i => {
      // Iterative: stacks can be deep.
      const chain = [];
      let k = i;
      while (k != null && cat[k] === undefined) {
        chain.push(k);
        k = st.data[k][sPrefix];
      }
      for (let j = chain.length - 1; j >= 0; j--) {
        const idx = chain[j];
        const row = st.data[idx];
        const parent = row[sPrefix];
        const frame = f.data[row[sFrame]];
        const c = frame?.[fCat];
        cat[idx] = c != null ? c : parent != null ? cat[parent] : null;
        scr[idx] = scriptOfFrame(row[sFrame]) ?? (parent != null ? scr[parent] : null);
      }
    };
    const sm = th.samples;
    const sStack = sm.schema.stack;
    const sTime = sm.schema.time;
    const sCpu = cpuUnit != null ? sm.schema.threadCPUDelta : undefined;
    let prevTime = null;
    for (const row of sm.data) {
      const stack = row[sStack];
      const time = row[sTime];
      const gap = prevTime != null && time != null ? Math.min(Math.max(time - prevTime, 0), 50) : interval;
      prevTime = time ?? prevTime;
      if (stack == null) {
        continue;
      }
      // CPU used since the last sample: 0 while the thread sleeps.
      const ms = sCpu != null ? (row[sCpu] ?? 0) * cpuUnit : gap;
      if (ms <= 0) {
        continue;
      }
      resolve(stack);
      const name = categories[cat[stack]]?.name ?? "Other";
      if (name === "Idle") {
        continue;
      }
      busy += ms;
      const kind = KIND[name] ?? "Other work";
      kinds.set(kind, (kinds.get(kind) ?? 0) + ms);
      const s = scr[stack];
      if (s) {
        const e = scripts.get(s.key) ?? { ...s, ms: 0 };
        e.ms += ms;
        scripts.set(s.key, e);
      }
    }
  };

  const visit = (p, categories) => {
    if (typeof p === "string") {
      p = JSON.parse(p);
    }
    const cats = p.meta?.categories ?? categories ?? [];
    interval = p.meta?.interval || interval;
    const cpuUnit = PER_MS[p.meta?.sampleUnits?.threadCPUDelta] ?? null;
    for (const th of p.threads ?? []) {
      thread(th, cats, cpuUnit);
    }
    for (const sub of p.processes ?? []) {
      visit(sub, cats);
    }
  };
  visit(profile, null);

  const sorted = m => [...m].sort((a, b) => b[1] - a[1]);
  return {
    busyMs: busy,
    threads,
    kinds: sorted(kinds).map(([label, ms]) => ({ label, ms })),
    scripts: [...scripts.values()].sort((a, b) => b.ms - a.ms).slice(0, 8),
  };
}

function measureHeap(e) {
  try {
    const { path, prefixes } = e.data;
    const ours = file => prefixes.some(p => file.startsWith(p));
    const snap = ChromeUtils.readHeapSnapshot(path);

    const heap = snap.takeCensus({ breakdown: { by: "count", count: true, bytes: true } }).bytes;
    const code = snap.takeCensus({
      breakdown: {
        by: "filename",
        then: { by: "count", count: false, bytes: true },
        noFilename: { by: "count", count: false, bytes: false },
      },
    });
    const files = {};
    for (const [file, v] of Object.entries(code)) {
      if (file !== "noFilename" && ours(file)) {
        files[file] = { code: v.bytes, held: 0 };
      }
    }

    const tree = snap.computeDominatorTree();
    const byFile = {
      by: "filename",
      then: { by: "count", count: true, bytes: false },
      noFilename: { by: "count", count: true, bytes: false },
    };
    const fileOf = id => {
      const d = snap.describeNode(byFile, id);
      for (const k in d) {
        if (k !== "noFilename" && d[k].count) {
          return k;
        }
      }
      return null;
    };
    const stack = [tree.root];
    while (stack.length) {
      const id = stack.pop();
      const file = fileOf(id);
      if (file && ours(file)) {
        (files[file] ??= { code: 0, held: 0 }).held += tree.getRetainedSize(id);
        continue;
      }
      const kids = tree.getImmediatelyDominated(id);
      if (kids) {
        for (const k of kids) {
          stack.push(k);
        }
      }
    }
    for (const f of Object.values(files)) {
      f.held = Math.max(f.held, f.code);
    }
    postMessage({ files, heap });
  } catch (err) {
    postMessage({ error: String(err?.message || err) });
  }
}
