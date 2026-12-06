// ==UserScript==
// @name           Firefox-Zen Performance
// @description    Performance tab of the Library: what uses memory and CPU, by site, extension and Firefox-Zen itself
// @include        main
// ==/UserScript==

// The measuring is the background module JS/firefox-zen-performance.sys.mjs;
// this builds the Library's Performance tab (JS/firefox-zen-library.uc.js
// calls window.FirefoxZenPerformance.buildView() and .stopView()).
//
// Four pages:
// - Overview: the total, a bar of where it goes (websites, Firefox,
//   extensions, graphics, other), the last 30 minutes, and what's worth a
//   look (a site that's big, growing or busy in the background).
// - Sites: one row per site (Firefox gives each its own process) with its
//   tabs, from every window. Unload or reload a site's tabs from here.
//   After a scan: each tab's memory and what the site's memory is made of.
// - Extensions: after a scan, each extension's own memory and what its
//   scripts use inside the pages you have open.
// - Firefox-Zen: what its scripts, interface and icons take, by feature.
//
// Also, only when clicked: Free memory (every process cleans up), Record
// 10 s on a site (Firefox's profiler, summed into where its CPU time went,
// with a way into the Firefox Profiler), Copy report (plain text for a bug
// report). Every chart can show its numbers as a table.
//
// Off (Settings → Performance), this script only shows a card to turn it on.

(function () {
  "use strict";

  const { FzPerformance } = ChromeUtils.importESModule("chrome://userscripts/content/firefox-zen-performance.sys.mjs");
  const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
  const { FzTabUnload } = ChromeUtils.importESModule("chrome://userscripts/content/firefox-zen-tab-unload.sys.mjs");
  const HTML_NS = "http://www.w3.org/1999/xhtml";
  const SVG_NS = "http://www.w3.org/2000/svg";
  const DEFAULT_FAVICON = "chrome://global/skin/icons/defaultFavicon.svg";
  const EXTENSION_ICON = "chrome://mozapps/skin/extensions/extensionGeneric.svg";
  const PAGES = [
    { id: "overview", label: "Overview" },
    { id: "sites", label: "Sites" },
    { id: "extensions", label: "Extensions" },
    { id: "firefox-zen", label: "Firefox-Zen" },
  ];

  // When something is worth a look.
  const HEAVY_SITE = 600 * 2 ** 20;
  const HEAVY_SHARE = 0.25;
  const GROWTH_WINDOW = 10 * 60 * 1000;
  const GROWTH_BYTES = 150 * 2 ** 20;
  const GROWTH_SHARE = 0.25;
  // Busy in the background: a fifth of one core (CPU is shown as a share of
  // the whole computer, so the bar is lower on computers with more cores).
  const BUSY_CORE = 0.2;
  const busyCpu = () => (BUSY_CORE * 100) / FzPerformance.cores();
  const BIG_FIREFOX = 1.5 * 2 ** 30;
  const BIG_GPU = 1.5 * 2 ** 30;
  const HEAVY_EXTENSION = 150 * 2 ** 20;
  // Loaded tabs not used for this long, this many of them, with Unload tabs
  // off: worth a look.
  const IDLE_TABS = 5;
  const RECORD_SECONDS = 10;
  // Kinds of work in a recording, colored in this order.
  const WORK_KINDS = ["Running scripts", "Styles & layout", "Drawing", "Page content", "Cleaning up memory", "Video & audio", "Network", "Other work"];

  function h(tag, attrs = {}, ...children) {
    const el = document.createElementNS(HTML_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) {
        continue;
      }
      if (k === "text") {
        el.textContent = v;
      } else if (k === "style" && typeof v === "object") {
        for (const [p, val] of Object.entries(v)) {
          el.style.setProperty(p, val);
        }
      } else if (typeof v === "function") {
        el.addEventListener(k.replace(/^on/, ""), v);
      } else {
        el.setAttribute(k, v === true ? "" : v);
      }
    }
    el.append(...children.flat().filter(c => c != null && c !== false));
    return el;
  }

  function s(tag, attrs = {}, ...children) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v != null && v !== false) {
        el.setAttribute(k, v);
      }
    }
    el.append(...children.filter(Boolean));
    return el;
  }

  // ---- words and numbers ----

  const MB = 2 ** 20;
  const GB = 2 ** 30;

  function bytes(n) {
    if (!Number.isFinite(n) || n <= 0) {
      return "0 MB";
    }
    if (n >= GB) {
      return `${(n / GB).toFixed(n >= 10 * GB ? 1 : 2)} GB`;
    }
    if (n >= 10 * MB) {
      return `${Math.round(n / MB)} MB`;
    }
    if (n >= MB) {
      return `${(n / MB).toFixed(1)} MB`;
    }
    return `${Math.max(1, Math.round(n / 1024))} KB`;
  }

  // Small but not nothing reads "<0.1%", not "0.0%" (common with many cores).
  const percent = n =>
    n == null ? "–" : n >= 10 ? `${Math.round(n)}%` : n >= 0.05 ? `${n.toFixed(1)}%` : n > 0 ? "<0.1%" : "0%";
  const share = (part, whole) => (whole > 0 ? (part / whole) * 100 : 0);
  const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

  function ago(t) {
    const sec = Math.max(0, Math.round((Date.now() - t) / 1000));
    if (sec < 5) {
      return "just now";
    }
    if (sec < 60) {
      return `${sec} s ago`;
    }
    const min = Math.round(sec / 60);
    return min < 60 ? `${min} min ago` : `${Math.round(min / 60)} h ago`;
  }

  const minutes = ms => plural(Math.max(1, Math.round(ms / 60000)), "minute");

  // "firefox-zen-menu-customizer.uc.js" → "Customize menus"
  const FEATURE_NAMES = {
    about: "About",
    colors: "Color schemes",
    "scheme-card": "Color schemes",
    "download-cue": "Download animation",
    "download-folders": "Downloads",
    "download-tools": "Downloads",
    "floating-urlbar": "Floating address bar",
    glance: "Glance",
    library: "Library",
    "menu-customizer": "Customize menus",
    mods: "Mods",
    notifications: "Notifications",
    performance: "Performance",
    "private-spaces": "Private spaces",
    settings: "Settings",
    setup: "First-run setup",
    "sidebar-tools": "Sidebar tools",
    "sidebar-urlbar": "Address bar in sidebar",
    spaces: "Spaces",
    store: "Storage",
    "tab-sections": "Tab sections",
    "tab-unload": "Unload tabs",
    touches: "Touches",
    "touches-gallery": "Touches",
    update: "Updates",
    "urlbar-newtab": "No New Tab page",
    "window-controls": "Window controls",
  };

  const HELPER_NAMES = { FzTouch: "Touches", FzStore: "Storage" };

  // A feature's window script and its modules count as one.
  function featureOf(url, modsPrefix) {
    if (modsPrefix && url.startsWith(modsPrefix)) {
      const id = decodeURIComponent(url.slice(modsPrefix.length).replace(/^\//, "").split("/")[0] || "mod");
      return { key: `mod:${id}`, label: `Mod: ${id}`, mod: true };
    }
    if (url.startsWith("chrome://userchromejs/")) {
      return { key: "loader", label: "Script loader" };
    }
    const file = url.split("/").pop();
    const m = /^firefox-zen-(.+?)\.(uc\.js|sys\.mjs)$/.exec(file);
    if (m) {
      const label = FEATURE_NAMES[m[1]] ?? m[1].replace(/-/g, " ").replace(/^./, c => c.toUpperCase());
      return { key: label, label };
    }
    // Helper folders (FzTouch/, FzStore/...)
    const dir = url.replace("chrome://userscripts/content/", "").split("/")[0];
    const label = HELPER_NAMES[dir] ?? dir.replace(/^Fz/, "");
    return { key: label, label };
  }

  // ---- tabs and processes ----

  // Every tab in every window, with the processes it uses.
  function allTabs() {
    const tabs = [];
    for (const win of Services.wm.getEnumerator("navigator:browser")) {
      if (!win.gBrowser) {
        continue;
      }
      const isPrivate = PrivateBrowsingUtils.isWindowPrivate(win);
      for (const tab of win.gBrowser.tabs) {
        const browser = tab.linkedBrowser;
        const bc = browser?.browsingContext;
        const loaded = !!tab.linkedPanel && !tab.hasAttribute("pending");
        const framePids = new Set();
        const walk = ctx => {
          const pid = ctx?.currentWindowGlobal?.osPid;
          if (pid > 0) {
            framePids.add(pid);
          }
          for (const child of ctx?.children ?? []) {
            walk(child);
          }
        };
        if (loaded) {
          walk(bc);
        }
        const wg = bc?.currentWindowGlobal;
        tabs.push({
          tab,
          win,
          isPrivate,
          loaded,
          pid: loaded ? wg?.osPid ?? -1 : -1,
          outerId: wg?.outerWindowId ?? -1,
          framePids,
          title: isPrivate ? "Private tab" : tab.label,
          icon: isPrivate ? DEFAULT_FAVICON : tab.getAttribute("image") || DEFAULT_FAVICON,
          url: browser?.currentURI?.spec ?? "",
          visible: tab.selected,
          audio: tab.soundPlaying,
        });
      }
    }
    return tabs;
  }

  // Processes of the newest sample, summed per key (a site with several
  // processes is one row), with their tabs.
  function buildModel() {
    const latest = FzPerformance.latest();
    if (!latest) {
      return null;
    }
    const tabs = allTabs();
    const byKey = new Map();
    for (const p of latest.processes) {
      let e = byKey.get(p.key);
      if (!e) {
        e = { key: p.key, label: p.label, hint: p.hint, group: p.group, site: p.site, memory: 0, cpu: null, pids: new Set(), tabs: [], hosts: [], private: true };
        byKey.set(p.key, e);
      }
      e.private &&= !!p.private;
      e.memory += p.memory;
      if (p.cpu != null) {
        e.cpu = (e.cpu ?? 0) + p.cpu;
      }
      e.pids.add(p.pid);
    }
    const keyOfPid = new Map();
    for (const e of byKey.values()) {
      for (const pid of e.pids) {
        keyOfPid.set(pid, e);
      }
    }
    for (const t of tabs) {
      const e = keyOfPid.get(t.pid);
      if (e) {
        e.tabs.push(t);
      }
      for (const pid of t.framePids) {
        const f = keyOfPid.get(pid);
        if (f && f !== e && !f.hosts.includes(t)) {
          f.hosts.push(t); // this site shows inside that tab (an ad, a video, a login...)
        }
      }
    }
    const groups = FzPerformance.GROUPS.map(g => ({ ...g, memory: 0 }));
    for (const e of byKey.values()) {
      const g = groups.find(x => x.id === e.group) ?? groups.at(-1);
      g.memory += e.memory;
    }
    const sites = [...byKey.values()].filter(e => e.group === "sites").sort((a, b) => b.memory - a.memory);
    const rest = [...byKey.values()].filter(e => e.group !== "sites").sort((a, b) => b.memory - a.memory);
    return { latest, tabs, byKey, groups, sites, rest, unloaded: tabs.filter(t => !t.loaded).length };
  }

  // A key's memory over the kept history: [{ t, v }]
  const seriesOf = key =>
    FzPerformance.history().map(x => ({ t: x.t, v: key ? x.keys[key] ?? 0 : x.total }));

  // Average CPU of the last few samples.
  function recentCpu(key, n = 3) {
    const hist = FzPerformance.history().slice(-n);
    const values = hist.map(x => x.cpu[key]).filter(v => v != null);
    return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
  }

  // Growth over the last GROWTH_WINDOW (or as much history as there is, once
  // it's at least that long).
  function growthOf(key) {
    const hist = FzPerformance.history();
    if (hist.length < 3) {
      return null;
    }
    const now = hist.at(-1);
    // Only while the same tabs stayed open: a site opened or given more tabs
    // since then didn't grow, it has more to hold. (Sites only: the rest
    // has no tabs to compare.)
    const then = key?.startsWith("site:")
      ? FzPerformance.steadySince(hist, x => x.tabs?.[key] ?? null, GROWTH_WINDOW)
      : hist.find(x => x.t >= now.t - GROWTH_WINDOW) ?? hist[0];
    if (!then || now.t - then.t < GROWTH_WINDOW * 0.9) {
      return null;
    }
    const a = then.keys[key];
    if (a == null) {
      return null;
    }
    const b = now.keys[key] ?? 0;
    return { from: a, to: b, delta: b - a, ms: now.t - then.t };
  }

  // ---- scan results, matched to what's open ----

  function scanFor(model) {
    const scan = FzPerformance.lastScan();
    if (!scan || !model) {
      return null;
    }
    // Each tab's own memory: its top window's reports.
    const tabBytes = new Map();
    // key → { parts, items: { part: { item: bytes } }, frames, images, extensions },
    // summed over the site's processes.
    const siteParts = new Map();
    const sum = (into, from) => {
      for (const [k, v] of Object.entries(from)) {
        into[k] = (into[k] ?? 0) + v;
      }
    };
    for (const [pid, p] of scan.processes) {
      const e = [...model.byKey.values()].find(x => x.pids.has(pid));
      if (e) {
        const d = siteParts.get(e.key) ?? { parts: {}, items: {}, frames: {}, images: {}, extensions: {} };
        sum(d.parts, p.parts);
        for (const [part, items] of Object.entries(p.items ?? {})) {
          sum((d.items[part] ??= {}), items);
        }
        sum(d.frames, p.frames ?? {});
        sum(d.extensions, p.extensions ?? {});
        for (const [k, img] of Object.entries(p.images ?? {})) {
          const into = (d.images[k] ??= { ...img, bytes: 0 });
          into.bytes += img.bytes;
        }
        siteParts.set(e.key, d);
      }
      for (const [id, w] of p.windows) {
        const t = model.tabs.find(x => x.outerId === id && x.pid === pid);
        if (t) {
          tabBytes.set(t.tab, w.bytes);
        }
      }
    }
    const extensions = [...scan.extensions.values()]
      .map(e => {
        const inPages = Object.values(e.pages).reduce((a, b) => a + b, 0);
        return { ...e, inPages, total: e.background + inPages };
      })
      .sort((a, b) => b.total - a.total);
    return { scan, tabBytes, siteParts, extensions };
  }

  // Firefox-Zen's share of each browser window's interface: its elements
  // out of all, times what the window's page (DOM, layout, styles) takes.
  // The open Library itself isn't counted.
  function interfaceEstimate(scan) {
    let total = 0;
    for (const win of Services.wm.getEnumerator("navigator:browser")) {
      const id = win.docShell?.outerWindowID;
      const windowBytes = scan.firefoxZen.windows.get(id);
      if (!windowBytes) {
        continue;
      }
      let all = 0;
      let ours = 0;
      const OURS = /^(fz-|firefox-zen)/;
      const isOurs = el =>
        OURS.test(el.id || "") ||
        OURS.test(el.localName) ||
        [...(el.classList ?? [])].some(c => OURS.test(c));
      const walk = (node, inside) => {
        for (let el = node.firstElementChild; el; el = el.nextElementSibling) {
          if (el.id === "fz-library") {
            continue;
          }
          const mine = inside || isOurs(el);
          all++;
          if (mine) {
            ours++;
          }
          const shadow = el.openOrClosedShadowRoot;
          if (shadow) {
            walk(shadow, mine);
          }
          walk(el, mine);
        }
      };
      walk(win.document, false);
      if (all) {
        total += (ours / all) * windowBytes;
      }
    }
    return total;
  }

  // ---- actions ----

  async function unloadTabs(list) {
    let n = 0;
    for (const t of list) {
      const g = t.win.gBrowser;
      if (!t.loaded || t.tab.selected || t.tab.closing || !g?.discardBrowser) {
        continue;
      }
      try {
        await g.prepareDiscardBrowser?.(t.tab);
        if (g.discardBrowser(t.tab)) {
          n++;
        }
      } catch (e) {
        console.error("Firefox-Zen Performance: unload", e);
      }
    }
    FzPerformance.refresh();
    return n;
  }

  function reloadTabs(list) {
    for (const t of list) {
      if (t.loaded) {
        t.win.gBrowser.reloadTab(t.tab);
      }
    }
    FzPerformance.refresh();
  }

  function showTab(t) {
    window.FirefoxZenLibrary?.close();
    if (t.win !== window) {
      t.win.focus();
    }
    t.win.gBrowser.selectedTab = t.tab;
  }

  const canUnload = list => list.some(t => t.loaded && !t.tab.selected);

  // ---- charts ----

  // One whole split into parts: tall (28px, shares printed inside) or thin.
  // parts: [{ id, label, value, hint }], colored by their place in `order`.
  // With onPick, each part and its legend entry is a button: clicking shows
  // that part's details (picked marks the one shown).
  function segmentedBar(parts, { order, tall = false, label, onPick, picked, format = bytes }) {
    const total = parts.reduce((a, p) => a + p.value, 0);
    const shown = parts.filter(p => p.value > 0);
    const pick = p => e => {
      e.stopPropagation();
      onPick(p.id);
    };
    const bar = h("div", {
      class: `fz-perf-bar${tall ? " fz-perf-bar-tall" : ""}`,
      role: "img",
      "aria-label": `${label}: ${shown.map(p => `${p.label} ${format(p.value)} (${percent(share(p.value, total))})`).join(", ")}`,
    });
    for (const p of shown) {
      const pct = share(p.value, total);
      bar.append(
        h(
          "span",
          {
            class: "fz-perf-bar-part",
            "data-slot": String(order.indexOf(p.id) + 1),
            "data-picked": picked === p.id,
            "data-dim": !!picked && picked !== p.id,
            onclick: onPick ? pick(p) : null,
            style: { "flex-grow": String(p.value) },
            title: `${p.label}: ${format(p.value)} (${percent(pct)})${p.hint ? `\n${p.hint}` : ""}`,
          },
          tall && pct >= 9 ? h("span", { class: "fz-perf-bar-text", text: percent(pct) }) : null
        )
      );
    }
    const legend = h(
      "ul",
      { class: "fz-perf-legend" },
      shown.map(p => {
        const content = [
          h("span", { class: "fz-perf-swatch", "data-slot": String(order.indexOf(p.id) + 1) }),
          h("span", { class: "fz-perf-legend-name", text: p.label }),
          h("span", { class: "fz-perf-legend-value", text: format(p.value) }),
        ];
        return h(
          "li",
          { title: p.hint ?? "" },
          onPick
            ? h("button", { type: "button", class: "fz-perf-legend-button", "aria-pressed": String(picked === p.id), "data-dim": !!picked && picked !== p.id, onclick: pick(p) }, ...content)
            : content
        );
      })
    );
    return h("div", { class: `fz-perf-bar-wrap${onPick ? " fz-perf-bar-pickable" : ""}` }, bar, legend);
  }

  // A small trend line. With onClick it's a button that opens the big chart.
  function sparkline(points, { width = 72, height = 22, onClick, label } = {}) {
    if (points.length < 2) {
      return h("span", { class: "fz-perf-spark fz-perf-spark-empty" });
    }
    if (onClick) {
      return h(
        "button",
        {
          type: "button",
          class: "fz-perf-spark-button",
          title: `${label}: show the last 30 minutes bigger`,
          "aria-label": `${label}: show the chart bigger`,
          onclick: e => {
            e.stopPropagation();
            onClick();
          },
          onkeydown: e => e.stopPropagation(),
        },
        sparkline(points, { width, height })
      );
    }
    const max = Math.max(...points.map(p => p.v));
    const min = Math.min(...points.map(p => p.v));
    const span = Math.max(max - min, max * 0.05, 1);
    const x = i => (i / (points.length - 1)) * (width - 4) + 2;
    const y = v => height - 3 - ((v - min) / span) * (height - 6);
    const d = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
    const last = points.at(-1);
    return s(
      "svg",
      { class: "fz-perf-spark", width, height, viewBox: `0 0 ${width} ${height}`, "aria-hidden": "true" },
      s("path", { d, class: "fz-perf-spark-line" }),
      s("circle", { cx: x(points.length - 1), cy: y(last.v), r: 2.5, class: "fz-perf-spark-dot" })
    );
  }

  // A value over time (memory by default), with a crosshair and tooltip.
  // format: how values read; floor: the least the scale goes up to; tone:
  // "cpu" draws in the second series color.
  // tableKey: which "Show as table" this is, remembered open or closed (the
  // big chart's tables share one for every site).
  function timeChart(points, { title, format = bytes, height = 150, floor = 0, tone, tableKey = title } = {}) {
    const W = 680;
    const H = height;
    const pad = { l: 56, r: 12, t: 10, b: 22 };
    const wrap = h("div", { class: "fz-perf-chart", "data-tone": tone ?? null });
    if (points.length < 2) {
      wrap.append(
        h("p", {
          class: "fz-hint fz-perf-chart-empty",
          text: `The chart fills in as Firefox is checked every ${FzPerformance.intervalMs() / 1000} seconds.`,
        })
      );
      return wrap;
    }
    const t0 = points[0].t;
    const t1 = points.at(-1).t;
    const max = Math.max(floor, ...points.map(p => p.v)) * 1.1 || 1;
    const x = t => pad.l + ((t - t0) / Math.max(1, t1 - t0)) * (W - pad.l - pad.r);
    const y = v => H - pad.b - (v / max) * (H - pad.t - pad.b);
    const line = points.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
    const area = `${line}L${x(t1).toFixed(1)},${y(0)}L${x(t0).toFixed(1)},${y(0)}Z`;

    const grid = [0, 0.5, 1].map(f => {
      const v = (max / 1.1) * f;
      return s(
        "g",
        { class: "fz-perf-grid" },
        s("line", { x1: pad.l, x2: W - pad.r, y1: y(v), y2: y(v) }),
        s("text", { x: pad.l - 8, y: y(v) + 4, "text-anchor": "end" }, document.createTextNode(format(v)))
      );
    });
    const xLabels = [
      s("text", { x: pad.l, y: H - 4, "text-anchor": "start" }, document.createTextNode(ago(t0).replace("just now", "now"))),
      s("text", { x: W - pad.r, y: H - 4, "text-anchor": "end" }, document.createTextNode("now")),
    ];
    const cross = s("line", { class: "fz-perf-cross", y1: pad.t, y2: H - pad.b, hidden: "true" });
    const dot = s("circle", { class: "fz-perf-cross-dot", r: 4.5, hidden: "true" });
    const svg = s(
      "svg",
      { viewBox: `0 0 ${W} ${H}`, class: "fz-perf-chart-svg", role: "img", "aria-label": `${title}: now ${format(points.at(-1).v)}` },
      ...grid,
      ...xLabels,
      s("path", { d: area, class: "fz-perf-area" }),
      s("path", { d: line, class: "fz-perf-line" }),
      cross,
      dot
    );
    const tip = h("div", { class: "fz-perf-tip", hidden: true });
    const hide = () => {
      cross.setAttribute("hidden", "true");
      dot.setAttribute("hidden", "true");
      tip.hidden = true;
    };
    svg.addEventListener("pointermove", e => {
      const r = svg.getBoundingClientRect();
      const px = ((e.clientX - r.left) / r.width) * W;
      let best = points[0];
      for (const p of points) {
        if (Math.abs(x(p.t) - px) < Math.abs(x(best.t) - px)) {
          best = p;
        }
      }
      const cx = x(best.t);
      const cy = y(best.v);
      cross.setAttribute("x1", cx);
      cross.setAttribute("x2", cx);
      cross.removeAttribute("hidden");
      dot.setAttribute("cx", cx);
      dot.setAttribute("cy", cy);
      dot.removeAttribute("hidden");
      tip.replaceChildren(h("strong", { text: format(best.v) }), h("span", { text: ago(best.t) }));
      tip.hidden = false;
      const left = (cx / W) * r.width;
      tip.style.left = `${Math.min(Math.max(left, 50), r.width - 50)}px`;
      tip.style.top = `${(cy / H) * r.height}px`;
    });
    svg.addEventListener("pointerleave", hide);
    wrap.append(svg, tip, chartTable(points, title, format, tableKey));
    return wrap;
  }

  // A chart's numbers as a table (screen readers, exact values), newest
  // first. Built only while open; stays open across refreshes.
  function chartTable(points, title, format, key) {
    const fill = d => {
      if (d.querySelector("table")) {
        return;
      }
      const rows = points
        .slice()
        .reverse()
        .map(p =>
          h(
            "tr",
            {},
            h("td", { text: new Date(p.t).toLocaleTimeString() }),
            h("td", { text: ago(p.t) }),
            h("td", { class: "fz-perf-num", text: format(p.v) })
          )
        );
      d.append(
        h(
          "div",
          { class: "fz-perf-table-scroll" },
          h(
            "table",
            { class: "fz-perf-table" },
            h("caption", { text: title }),
            h("thead", {}, h("tr", {}, h("th", { scope: "col", text: "Time" }), h("th", { scope: "col", text: "" }), h("th", { scope: "col", class: "fz-perf-num", text: "Value" }))),
            h("tbody", {}, rows)
          )
        )
      );
    };
    const d = h(
      "details",
      {
        class: "fz-perf-table-toggle",
        ontoggle: ev => {
          if (ev.currentTarget.open) {
            tablesOpen.add(key);
            fill(ev.currentTarget);
          } else {
            tablesOpen.delete(key);
          }
          saveView();
        },
      },
      h("summary", { text: "Show as table" })
    );
    if (tablesOpen.has(key)) {
      d.open = true;
      fill(d);
    }
    return d;
  }

  // ---- pieces ----

  function iconImg(src, cls = "fz-perf-icon") {
    const img = h("img", { class: cls, src: src || DEFAULT_FAVICON, alt: "" });
    img.addEventListener("error", () => (img.src = DEFAULT_FAVICON), { once: true });
    return img;
  }

  const STATUS_ICON = { good: "✓", warning: "!", serious: "!", critical: "!!" };
  const STATUS_LABEL = { good: "Good", warning: "Worth a look", serious: "High", critical: "Very high" };

  function badge(kind, text, title) {
    return h("span", { class: "fz-perf-badge", "data-status": kind, title: title ?? "" }, text);
  }

  function button(text, onclick, { primary = false, title, disabled = false } = {}) {
    return h("button", {
      type: "button",
      class: `fz-reset${primary ? " fz-primary" : ""}`,
      text,
      title,
      disabled,
      onclick: e => {
        e.stopPropagation();
        onclick(e);
      },
    });
  }

  function emptyCard(title, text, ...actions) {
    return h(
      "div",
      { class: "fz-perf-empty" },
      h("strong", { text: title }),
      h("p", { class: "fz-hint", text }),
      actions.length ? h("div", { class: "fz-perf-actions" }, ...actions) : null
    );
  }

  function section(title, ...content) {
    const extra = content[0] && !(content[0] instanceof Node) && typeof content[0] === "object" && !Array.isArray(content[0]) ? content.shift().class : "";
    return h(
      "section",
      { class: `fz-category fz-perf-section ${extra}`.trim() },
      h("h3", { class: "fz-category-title", text: title }),
      ...content
    );
  }

  // ---- state ----

  let view = null;
  let body = null;
  let subtitle = null;
  // Remembered for every window and across restarts: the page, the Sites
  // sort and which tables show. Not the search, which starts empty.
  const VIEW_PREFS = {
    page: "firefox-zen.performance.view.page",
    sort: "firefox-zen.performance.view.sort",
    tables: "firefox-zen.performance.view.tables",
  };
  const SORTS = ["memory", "cpu", "growth"];
  const TABLE_KEYS = ["overview", "popup-memory", "popup-cpu"];
  const prefString = (name, fallback) => {
    try {
      return Services.prefs.getStringPref(name, fallback);
    } catch {
      return fallback;
    }
  };
  let page = PAGES.some(p => p.id === prefString(VIEW_PREFS.page, "")) ? prefString(VIEW_PREFS.page, "") : "overview";
  const open = new Set(); // expanded rows
  const pickedPart = new Map(); // site key → the part whose details show
  let chartKey = null; // the process key whose big chart is open
  let popup = null;
  let renderQueued = false;
  let lastError = null;
  const addonIcons = new Map();
  const tablesOpen = new Set( // chart tables that show
    prefString(VIEW_PREFS.tables, "")
      .split(",")
      .filter(k => TABLE_KEYS.includes(k))
  );
  let sortBy = SORTS.includes(prefString(VIEW_PREFS.sort, "")) ? prefString(VIEW_PREFS.sort, "") : "memory"; // Sites
  let query = ""; // Sites: the search
  let sitesBar = null; // Sites: search and sort, kept across refreshes
  let copiedAt = 0;
  let tickTimer = null;
  // Panels shown by the last render and this one: only a newly opened one
  // fades in, not every one at each refresh.
  let shownBefore = new Set();
  let shownNow = new Set();
  const fresh = id => {
    shownNow.add(id);
    return !shownBefore.has(id);
  };

  // Which control has focus, in a way that survives a rebuild: its kind and
  // words (numbers left out, they change at each refresh).
  const focusKey = el =>
    `${el.localName}|${el.className}|${el.getAttribute("role") ?? ""}|${(el.getAttribute("aria-label") || el.textContent || "").replace(/[d.,:%]+/g, "#").slice(0, 80)}`;
  const FOCUSABLE = "button, summary, input, [tabindex]";
  // Rebuilds what's inside container, then gives focus back to the same
  // control (or the one at its place) if it had it.
  function keepFocus(container, rebuild) {
    const active = document.activeElement;
    const had = active && container.contains(active) && active !== container ? active : null;
    const before = had ? [...container.querySelectorAll(FOCUSABLE)] : [];
    const key = had && focusKey(had);
    const index = before.indexOf(had);
    rebuild();
    if (!had || had.isConnected) {
      return;
    }
    // A disabled button (Record while recording) can't hold focus: the
    // next one that can, or the one before.
    const after = [...container.querySelectorAll(FOCUSABLE)];
    const ok = el => el && !el.disabled;
    const same = after.find(el => focusKey(el) === key);
    const near = [...after.slice(index), ...after.slice(0, index).reverse()].find(ok);
    (ok(same) ? same : near)?.focus({ preventScroll: true });
  }

  // A default (overview, memory, no tables) is cleared rather than written.
  function saveView() {
    const set = (name, value, fallback) =>
      value === fallback ? Services.prefs.clearUserPref(name) : Services.prefs.setStringPref(name, value);
    set(VIEW_PREFS.page, page, "overview");
    set(VIEW_PREFS.sort, sortBy, "memory");
    set(VIEW_PREFS.tables, [...tablesOpen].filter(k => TABLE_KEYS.includes(k)).join(","), "");
  }

  function queueRender() {
    if (renderQueued || !view?.isConnected) {
      return;
    }
    renderQueued = true;
    window.requestAnimationFrame(() => {
      renderQueued = false;
      render();
    });
  }

  function addonIcon(id) {
    if (!addonIcons.has(id)) {
      addonIcons.set(id, EXTENSION_ICON);
      AddonManager.getAddonByID(id)
        .then(a => {
          const url = a?.getPreferredIconURL?.(32) || a?.iconURL;
          if (url) {
            addonIcons.set(id, url);
            queueRender();
          }
        })
        .catch(() => {});
    }
    return addonIcons.get(id);
  }

  async function runScan() {
    lastError = null;
    try {
      await FzPerformance.scan();
    } catch (e) {
      lastError = `The scan failed: ${e.message}`;
      queueRender();
    }
  }

  async function runMeasure() {
    lastError = null;
    try {
      await FzPerformance.scan();
      await FzPerformance.measureScripts();
    } catch (e) {
      lastError = `Measuring failed: ${e.message}`;
      queueRender();
    }
  }

  async function runFree() {
    lastError = null;
    try {
      await FzPerformance.freeMemory();
    } catch (e) {
      lastError = `Freeing memory failed: ${e.message}`;
      queueRender();
    }
  }

  async function runRecord(e) {
    lastError = null;
    try {
      await FzPerformance.record({ key: e.key, label: e.label, pids: e.pids, seconds: RECORD_SECONDS });
    } catch (err) {
      lastError = `Recording failed: ${err.message}`;
      queueRender();
    }
  }

  async function openRecording() {
    lastError = null;
    try {
      await FzPerformance.openRecording();
      // Out of the way of the new tab; on failure it stays open to say why.
      window.FirefoxZenLibrary?.close();
    } catch (e) {
      console.error("Firefox-Zen Performance: open recording", e);
      lastError = `Couldn't open the Firefox Profiler: ${e.message}`;
      queueRender();
    }
  }

  // ---- the view ----

  function buildView() {
    subtitle = h("span", { class: "fz-subtitle fz-perf-updated" });
    const tabs = h(
      "nav",
      { class: "fz-perf-tabs", role: "tablist", "aria-label": "Performance pages" },
      PAGES.map(p =>
        h("button", {
          type: "button",
          role: "tab",
          class: "fz-perf-tab",
          "data-page": p.id,
          text: p.label,
          onclick: () => {
            page = p.id;
            saveView();
            render();
            view.scrollTop = 0;
          },
        })
      )
    );
    body = h("div", { class: "fz-perf-body" });
    view = h(
      "div",
      { class: "fz-settings-view fz-perf-view" },
      h("header", { class: "fz-header fz-perf-header" }, h("h2", { text: "Performance" }), subtitle, tabs),
      body
    );
    FzPerformance.refresh();
    render();
    return view;
  }

  function stopView() {
    chartKey = null;
    sitesBar = null;
    query = "";
    clearTimeout(tickTimer);
    tickTimer = null;
    popup?.remove();
    popup = null;
    view = null;
    body = null;
  }

  function render() {
    if (!body) {
      return;
    }
    for (const b of view.querySelectorAll(".fz-perf-tab")) {
      b.setAttribute("aria-selected", String(b.dataset.page === page));
    }
    view.querySelector(".fz-perf-tabs").hidden = !FzPerformance.enabled();

    if (!FzPerformance.enabled()) {
      chartKey = null;
      renderPopup(null);
      subtitle.textContent = "Off";
      body.replaceChildren(buildOff());
      return;
    }
    const model = buildModel();
    if (!model) {
      subtitle.textContent = "Measuring…";
      body.replaceChildren(h("p", { class: "fz-hint fz-perf-loading", text: "Measuring…" }));
      return;
    }
    const scanned = scanFor(model);
    shownBefore = shownNow;
    shownNow = new Set();
    const away = FzPerformance.away();
    subtitle.textContent = `Updated ${ago(model.latest.t)} · ${away ? "every 60 s while you're away" : `every ${FzPerformance.intervalMs() / 1000} s`}`;
    const error = lastError && h("div", { class: "fz-banner fz-banner-warning", role: "alert" }, h("span", { class: "fz-banner-text", text: lastError }));
    const content = {
      overview: buildOverview,
      sites: buildSites,
      extensions: buildExtensions,
      "firefox-zen": buildFirefoxZen,
    }[page](model, scanned);
    const nodes = [content].flat().filter(Boolean);
    keepFocus(body, () => {
      // The Sites search stays in place, so typing in it isn't interrupted.
      // (So it comes first, the error after it.)
      if (nodes[0] === sitesBar && body.firstChild === sitesBar) {
        while (body.lastChild !== sitesBar) {
          body.lastChild.remove();
        }
        body.append(...[error, ...nodes.slice(1)].filter(Boolean));
      } else if (nodes[0] === sitesBar) {
        body.replaceChildren(...[sitesBar, error, ...nodes.slice(1)].filter(Boolean));
      } else {
        body.replaceChildren(...[error, ...nodes].filter(Boolean));
      }
    });
    renderPopup(model);
    // A countdown while recording, and "Copied" going away.
    clearTimeout(tickTimer);
    tickTimer = null;
    if (FzPerformance.recording() || Date.now() - copiedAt < 3000) {
      tickTimer = setTimeout(queueRender, 1000);
    }
  }

  function buildOff() {
    return emptyCard(
      "Performance is off",
      "Turn it on to see what's using memory and CPU: which sites, which extensions, and how much is Firefox-Zen itself. " +
        "While it's on, Firefox is checked every few seconds, a very small cost. Off, nothing runs.",
      button("Turn on", () => Services.prefs.setBoolPref(FzPerformance.PREFS.enabled, true), { primary: true })
    );
  }

  function scanButton(scanned, { label = "Scan now" } = {}) {
    const busy = FzPerformance.scanning();
    return button(busy ? "Scanning…" : scanned ? "Scan again" : label, runScan, {
      primary: !scanned,
      disabled: busy,
      title: "Count memory in detail, like about:memory: per tab, per extension and per kind of memory. Takes a moment.",
    });
  }

  function scanNote(scanned) {
    return h(
      "span",
      { class: "fz-hint" },
      scanned ? `Scanned ${ago(scanned.scan.t)}. Numbers from the scan don't update by themselves.` : ""
    );
  }

  // ---- the big chart of one site or process ----

  function openChart(key) {
    chartKey = key;
    render();
    popup?.querySelector(".fz-perf-popup-close")?.focus();
  }

  function closeChart() {
    chartKey = null;
    popup?.remove();
    popup = null;
    // Back to the Library, so Esc closes it again.
    document.getElementById("fz-library")?.focus({ preventScroll: true });
  }

  // Over the Library, so it stays put while the view scrolls and refreshes.
  // Not redrawn while the pointer is on a chart (its tooltip would vanish).
  function renderPopup(model) {
    const e = chartKey && model?.byKey.get(chartKey);
    if (!e) {
      if (popup) {
        closeChart();
      }
      return;
    }
    if (popup?.querySelector(".fz-perf-chart-svg:hover")) {
      popup.dataset.stale = "true";
      for (const id of shownBefore) {
        if (id.startsWith("popup:")) {
          shownNow.add(id);
        }
      }
      return;
    }
    const root = document.getElementById("fz-library");
    if (!root) {
      return;
    }
    if (!popup) {
      popup = h("div", {
        class: "fz-perf-popup-backdrop",
        onclick: ev => ev.target === popup && closeChart(),
        onkeydown: ev => {
          if (ev.key === "Escape") {
            ev.preventDefault();
            ev.stopPropagation();
            closeChart();
          }
        },
        onpointerleave: () => popup?.dataset.stale && render(),
      });
      // The Library's own pointer handling (dragging) stays out of it.
      popup.addEventListener("pointerdown", ev => ev.stopPropagation());
      root.append(popup);
    }
    delete popup.dataset.stale;

    // From when the site first showed up, not zeros before its tabs opened.
    const hist = FzPerformance.history();
    const from = Math.max(0, hist.findIndex(x => x.keys[e.key] != null));
    const memory = seriesOf(e.key).slice(from);
    const cpu = FzPerformance.history()
      .filter(x => x.cpu[e.key] != null)
      .map(x => ({ t: x.t, v: x.cpu[e.key] }));
    const values = memory.map(p => p.v);
    const first = memory[0];
    const change = first ? e.memory - first.v : 0;
    const stat = (label, value, hint) =>
      h("div", { class: "fz-perf-stat", title: hint ?? "" }, h("span", { class: "fz-perf-stat-label", text: label }), h("span", { class: "fz-perf-stat-value", text: value }));
    const avgCpu = cpu.length ? cpu.reduce((a, p) => a + p.v, 0) / cpu.length : null;
    const isSite = e.group === "sites" && e.tabs.length;
    const icon = e.tabs[0]?.icon;

    const dialog = h(
      "div",
      { class: "fz-perf-popup", role: "dialog", "aria-modal": "true", "aria-label": `${e.label}, last 30 minutes` },
      h(
        "header",
        { class: "fz-perf-popup-head" },
        e.group === "sites" ? iconImg(icon) : h("span", { class: "fz-perf-swatch", "data-slot": String(FzPerformance.GROUPS.findIndex(g => g.id === e.group) + 1) }),
        h(
          "div",
          { class: "fz-perf-row-text" },
          h("strong", { class: "fz-perf-popup-title", text: e.label }),
          h("span", {
            class: "fz-hint",
            text: [isSite ? plural(e.tabs.length, "tab") : e.hint, first && `since ${ago(first.t).replace("just now", "now")}`, `checked every ${FzPerformance.intervalMs() / 1000} s`]
              .filter(Boolean)
              .join(" · "),
          })
        ),
        h("button", { type: "button", class: "fz-perf-part-close fz-perf-popup-close", title: "Close (Esc)", "aria-label": "Close", onclick: closeChart })
      ),
      h(
        "div",
        { class: "fz-perf-stats" },
        stat("Now", bytes(e.memory)),
        values.length > 1 && stat("Lowest", bytes(Math.min(...values))),
        values.length > 1 && stat("Highest", bytes(Math.max(...values))),
        values.length > 1 && stat("Change", `${change >= 0 ? "↑ " : "↓ "}${bytes(Math.abs(change))}`, "From the first point on the chart to now"),
        avgCpu != null && stat("CPU on average", percent(avgCpu), "Of the whole computer")
      ),
      h("div", { class: "fz-perf-detail-title", text: "Memory" }),
      timeChart(memory, { title: `${e.label}'s memory`, height: 220, tableKey: "popup-memory" }),
      h("div", { class: "fz-perf-detail-title", text: "CPU" }),
      timeChart(cpu, { title: `${e.label}'s CPU`, height: 130, format: percent, floor: 1, tone: "cpu", tableKey: "popup-cpu" }),
      isSite && FzPerformance.lastRecording()?.key === e.key && recordingPanel(FzPerformance.lastRecording(), e, "popup:"),
      h(
        "div",
        { class: "fz-perf-actions fz-perf-popup-actions" },
        isSite && canUnload(e.tabs) && button(e.tabs.length > 1 ? "Unload tabs" : "Unload tab", () => unloadTabs(e.tabs)),
        isSite && button(e.tabs.length > 1 ? "Reload tabs" : "Reload", () => reloadTabs(e.tabs)),
        isSite && recordButton(e),
        e.group === "sites" &&
          button("Details", () => {
            closeChart();
            goPage("sites", e.key);
          })
      )
    );
    // The dialog itself stays: where it's scrolled to and what has focus
    // survive the refresh, and it doesn't pop in again.
    const current = popup.firstElementChild;
    if (current) {
      current.setAttribute("aria-label", dialog.getAttribute("aria-label"));
      keepFocus(current, () => current.replaceChildren(...dialog.childNodes));
    } else {
      popup.append(dialog);
    }
  }

  // ---- Overview ----

  function buildOverview(model, scanned) {
    const total = model.latest.total;
    const ram = FzPerformance.systemMemory();
    const order = FzPerformance.GROUPS.map(g => g.id);
    const hero = h(
      "div",
      { class: "fz-perf-hero" },
      h("span", { class: "fz-perf-hero-label", text: "Firefox is using" }),
      h("span", { class: "fz-perf-hero-value", text: bytes(total) }),
      h(
        "span",
        { class: "fz-hint" },
        [
          ram && `${percent(share(total, ram))} of this computer's ${bytes(ram)}`,
          model.latest.cpu != null && `CPU ${percent(model.latest.cpu)}`,
          plural(model.tabs.length, "tab") + (model.unloaded ? ` (${model.unloaded} unloaded)` : ""),
        ]
          .filter(Boolean)
          .join(" · ")
      )
    );
    const bar = segmentedBar(
      model.groups.map(g => ({ id: g.id, label: g.label, value: g.memory, hint: g.hint })),
      {
        order,
        tall: true,
        label: "Where Firefox's memory goes",
        onPick: id => {
          if (id === "sites") {
            goPage("sites");
          } else if (id === "extensions") {
            goPage("extensions");
          } else {
            view.querySelector(".fz-perf-helpers")?.scrollIntoView({ behavior: "smooth", block: "start" });
          }
        },
      }
    );

    const freeing = FzPerformance.freeing();
    const freed = FzPerformance.lastFree();
    const summaryActions = h(
      "div",
      { class: "fz-perf-actions fz-perf-summary-actions" },
      button(freeing ? "Freeing memory…" : "Free memory", runFree, {
        disabled: freeing,
        title: "What about:memory's Minimize memory usage does: every process cleans up and gives back memory it doesn't need. Pages may redraw pictures a moment later.",
      }),
      button("Copy report", copyReport, {
        title: "A plain-text summary to paste into a bug report or a forum post. It names sites, never tab titles or addresses; private sites stay unnamed.",
      }),
      h("span", {
        class: "fz-hint",
        text:
          Date.now() - copiedAt < 3000
            ? "Report copied"
            : freeing
              ? "Every process is cleaning up…"
              : freed
                ? `Freed ${bytes(freed.freed)} ${ago(freed.t)}${freed.freed < 20 * MB ? ": there wasn't much to free" : ""}`
                : "",
      })
    );
    const cost = FzPerformance.ownCost();
    const costShare = cost ? (cost.ms / cost.every) * 100 : 0;
    const costNote =
      cost &&
      h("p", {
        class: "fz-hint fz-perf-cost",
        text:
          `Watching costs Firefox about ${cost.ms < 0.1 ? "0.1" : cost.ms.toFixed(1)} ms every ${cost.every / 1000} s ` +
          `(${costShare < 0.01 ? "under 0.01" : costShare.toFixed(2)}% of one core). ` +
          (cost.away ? "Checking once a minute while you're away." : "Checks slow to once a minute while you're away."),
      });

    return [
      h("section", { class: "fz-perf-section fz-perf-summary" }, hero, bar, summaryActions),
      section("Worth a look", buildInsights(model, scanned)),
      section("Memory, last 30 minutes", timeChart(seriesOf(null), { title: "Firefox's memory", tableKey: "overview" })),
      section(
        "Biggest sites",
        model.sites.length
          ? h("div", { class: "fz-perf-list" }, model.sites.slice(0, 5).map(e => siteRow(model, scanned, e, { compact: true })))
          : h("p", { class: "fz-hint", text: "No websites open." }),
        model.sites.length > 5 &&
          h("button", { type: "button", class: "fz-link fz-perf-more", text: `All ${model.sites.length} sites`, onclick: () => goPage("sites") })
      ),
      section(
        "Firefox and its helpers",
        { class: "fz-perf-helpers" },
        h("p", { class: "fz-hint fz-perf-intro", text: "Besides websites, Firefox runs a few processes of its own. These are normal; what they use grows with the number of tabs, videos and windows." }),
        h("div", { class: "fz-perf-list" }, model.rest.map(e => restRow(e)))
      ),
      costNote,
    ];
  }

  function goPage(id, rowKey) {
    page = id;
    saveView();
    if (rowKey) {
      open.add(rowKey);
    }
    render();
    view.scrollTop = 0;
  }

  // What's worth a look: { status, title, text, action }
  function findInsights(model, scanned) {
    const out = [];
    const total = model.latest.total;
    for (const e of model.sites) {
      if (e.memory >= HEAVY_SITE || (e.memory >= 300 * MB && e.memory >= total * HEAVY_SHARE)) {
        out.push({
          status: e.memory >= 2 * HEAVY_SITE ? "critical" : "serious",
          weight: e.memory,
          title: `${e.label} uses ${bytes(e.memory)}`,
          text: `${e === model.sites[0] ? "More than any other site" : "One of the biggest sites"}, across ${plural(e.tabs.length, "tab")}. Unloading its tabs frees this; they reload when you open them.`,
          site: e,
          actions: ["unload", "details"],
        });
      }
    }
    for (const e of [...model.sites, ...model.rest]) {
      const g = growthOf(e.key);
      if (g && g.delta >= GROWTH_BYTES && g.delta >= g.from * GROWTH_SHARE) {
        out.push({
          status: "serious",
          weight: g.delta * 2,
          title: `${e.label} grew by ${bytes(g.delta)} in ${minutes(g.ms)}`,
          text:
            e.group === "sites"
              ? "A page that keeps growing usually leaks memory. Reloading it starts it fresh."
              : "Keep an eye on it. Free memory may give some back; closing tabs you don't need, or restarting Firefox, resets it.",
          site: e.group === "sites" ? e : null,
          actions: e.group === "sites" ? ["reload", "details"] : ["free"],
        });
      }
    }
    for (const e of model.sites) {
      const cpu = recentCpu(e.key);
      const inUse = e.tabs.some(t => t.visible || t.audio);
      if (cpu != null && cpu >= busyCpu() && !inUse) {
        out.push({
          status: cpu >= busyCpu() * 3 ? "serious" : "warning",
          weight: cpu * 50 * MB,
          title: `${e.label} keeps the CPU busy in the background (${percent(cpu)})`,
          text: "None of its tabs is showing or playing sound, yet it keeps working. That drains battery; unloading stops it.",
          site: e,
          actions: ["unload", "details"],
        });
      }
    }
    const firefox = model.byKey.get("firefox");
    if (firefox && firefox.memory >= BIG_FIREFOX) {
      out.push({
        status: "warning",
        weight: firefox.memory / 4,
        title: `The Firefox window uses ${bytes(firefox.memory)}`,
        text: "It grows with many tabs, windows and long sessions; Free memory gives some back, restarting Firefox resets it. The Firefox-Zen page shows how much of it is Firefox-Zen.",
        actions: ["free", "firefox-zen"],
      });
    }
    const gpu = model.byKey.get("gpu");
    if (gpu && gpu.memory >= BIG_GPU) {
      out.push({
        status: "warning",
        weight: gpu.memory / 4,
        title: `Graphics uses ${bytes(gpu.memory)}`,
        text: "Usually from videos, big images or many windows. Closing tabs with video frees it; Free memory may give some back.",
        actions: ["free"],
      });
    }
    if (!Services.prefs.getBoolPref(FzTabUnload.PREFS.enabled, false)) {
      let mins = FzTabUnload.DEFAULTS.minutes;
      try {
        mins = Math.min(1440, Services.prefs.getIntPref(FzTabUnload.PREFS.minutes, mins)) || FzTabUnload.DEFAULTS.minutes;
      } catch {}
      // Like Unload tabs would: not pinned, playing or excluded sites.
      const idle = model.tabs.filter(
        t =>
          t.loaded &&
          !t.tab.selected &&
          !t.audio &&
          !t.tab.pinned &&
          Date.now() - t.tab.lastAccessed >= mins * 60000 &&
          !FzTabUnload.isExcluded(t.tab.linkedBrowser?.currentURI)
      );
      if (idle.length >= IDLE_TABS) {
        out.push({
          status: "warning",
          weight: idle.length * 40 * MB,
          title: `${plural(idle.length, "tab")} you haven't used for ${minutes(mins * 60000)} are still loaded`,
          text: "They keep using memory, and some keep working. Unloading frees them; they stay in place and reload when you open them. Unload tabs can do this for you.",
          tabs: idle,
          actions: ["unload-idle", "turn-on-unload"],
        });
      }
    }
    for (const x of scanned?.extensions ?? []) {
      if (!x.builtIn && x.total >= HEAVY_EXTENSION) {
        out.push({
          status: "warning",
          weight: x.total,
          title: `The extension ${x.name} uses ${bytes(x.total)}`,
          text: "If you don't need it all the time, turning it off in Add-ons frees this.",
          actions: ["extensions"],
        });
      }
    }
    const rank = { critical: 3, serious: 2, warning: 1 };
    return out.sort((a, b) => rank[b.status] - rank[a.status] || b.weight - a.weight).slice(0, 4);
  }

  function buildInsights(model, scanned) {
    const list = findInsights(model, scanned);
    if (!list.length) {
      const span = FzPerformance.history().length > 1 ? ago(FzPerformance.history()[0].t).replace(" ago", "") : "";
      return h(
        "div",
        { class: "fz-perf-insight", "data-status": "good" },
        h("span", { class: "fz-perf-insight-icon", text: STATUS_ICON.good, "aria-hidden": "true" }),
        h(
          "div",
          { class: "fz-perf-insight-body" },
          h("strong", { text: "Nothing stands out" }),
          h("span", {
            class: "fz-hint",
            text: `No site is unusually big, growing or busy${span ? ` (watched for ${span})` : ""}. Growth shows after 10 minutes of watching.`,
          })
        )
      );
    }
    return h(
      "div",
      { class: "fz-perf-insights" },
      list.map(i => {
        const actions = i.actions.map(a => {
          switch (a) {
            case "unload":
              return canUnload(i.site.tabs) && button("Unload tabs", () => unloadTabs(i.site.tabs));
            case "reload":
              return button("Reload", () => reloadTabs(i.site.tabs));
            case "details":
              return button("Details", () => goPage("sites", i.site.key));
            case "firefox-zen":
              return button("Firefox-Zen", () => goPage("firefox-zen"));
            case "extensions":
              return button("Extensions", () => goPage("extensions"));
            case "free":
              return button(FzPerformance.freeing() ? "Freeing…" : "Free memory", runFree, { disabled: FzPerformance.freeing() });
            case "unload-idle":
              return button(`Unload ${i.tabs.length}`, () => unloadTabs(i.tabs));
            case "turn-on-unload":
              return button("Turn on Unload tabs", () => Services.prefs.setBoolPref(FzTabUnload.PREFS.enabled, true), {
                title: "Settings → Tabs & spaces: unloads tabs you haven't used for a while, by itself.",
              });
          }
          return null;
        });
        return h(
          "div",
          { class: "fz-perf-insight", "data-status": i.status },
          h("span", { class: "fz-perf-insight-icon", text: STATUS_ICON[i.status], title: STATUS_LABEL[i.status] }),
          h(
            "div",
            { class: "fz-perf-insight-body" },
            h("strong", { text: i.title }),
            h("span", { class: "fz-hint", text: i.text })
          ),
          h("div", { class: "fz-perf-actions" }, ...actions)
        );
      })
    );
  }

  // A process that isn't a website: what it is and what it uses.
  function restRow(e) {
    return h(
      "div",
      { class: "fz-perf-row fz-perf-row-static" },
      h(
        "div",
        { class: "fz-perf-row-main" },
        h("span", { class: "fz-perf-swatch", "data-slot": String(FzPerformance.GROUPS.findIndex(g => g.id === e.group) + 1) }),
        h(
          "div",
          { class: "fz-perf-row-text" },
          h("span", { class: "fz-perf-row-title", text: e.label }),
          h("span", { class: "fz-hint", text: e.hint })
        ),
        sparkline(seriesOf(e.key), { label: e.label, onClick: () => openChart(e.key) }),
        h("span", { class: "fz-perf-cpu", text: e.cpu != null ? `CPU ${percent(e.cpu)}` : "" }),
        h("span", { class: "fz-perf-value", text: bytes(e.memory) })
      )
    );
  }

  // ---- Sites ----

  function buildSitesBar() {
    if (!sitesBar) {
      const input = h("input", {
        type: "search",
        class: "fz-perf-search",
        placeholder: "Find a site or tab",
        "aria-label": "Find a site or tab",
        oninput: ev => {
          query = ev.target.value.trim().toLowerCase();
          render();
        },
        onkeydown: ev => {
          // Esc clears the search first, then closes the Library.
          if (ev.key === "Escape" && ev.target.value) {
            ev.preventDefault();
            ev.stopPropagation();
            ev.target.value = "";
            query = "";
            render();
          }
        },
      });
      input.value = query;
      sitesBar = h(
        "div",
        { class: "fz-perf-toolbar fz-perf-sites-bar" },
        input,
        h("span", { class: "fz-perf-spacer" }),
        h(
          "div",
          { class: "fz-perf-sort", role: "group", "aria-label": "Sort sites by" },
          h("span", { class: "fz-hint", text: "Sort by" }),
          [
            ["memory", "Memory"],
            ["cpu", "CPU"],
            ["growth", "Growth"],
          ].map(([id, label]) =>
            h("button", {
              type: "button",
              class: "fz-perf-sort-button",
              "data-sort": id,
              text: label,
              onclick: () => {
                sortBy = id;
                saveView();
                render();
              },
            })
          )
        )
      );
    }
    for (const b of sitesBar.querySelectorAll("[data-sort]")) {
      b.setAttribute("aria-pressed", String(b.dataset.sort === sortBy));
    }
    return sitesBar;
  }

  function sortSites(list) {
    const value = {
      memory: e => e.memory,
      cpu: e => recentCpu(e.key) ?? -1,
      growth: e => growthOf(e.key)?.delta ?? -Infinity,
    }[sortBy];
    return list.slice().sort((a, b) => value(b) - value(a) || b.memory - a.memory);
  }

  // The search: a site's name, or one of its tabs' title or address.
  function matches(e) {
    if (!query) {
      return true;
    }
    if (e.label.toLowerCase().includes(query)) {
      return true;
    }
    return [...e.tabs, ...e.hosts].some(t => !t.isPrivate && (t.title.toLowerCase().includes(query) || t.url.toLowerCase().includes(query)));
  }

  function buildSites(model, scanned) {
    const found = sortSites(model.sites.filter(matches));
    const embedded = found.filter(e => !e.tabs.length && e.hosts.length);
    const withTabs = found.filter(e => e.tabs.length || !e.hosts.length);
    const totalSites = model.groups.find(g => g.id === "sites").memory;
    return [
      buildSitesBar(),
      query && !found.length && h("p", { class: "fz-hint fz-perf-intro", text: "No open site or tab matches." }),
      h(
        "div",
        { class: "fz-perf-toolbar" },
        h("span", {
          class: "fz-hint",
          text: query ? `${plural(found.length, "site")} found` : `${plural(withTabs.length, "site")} · ${bytes(totalSites)} in all`,
        }),
        h("span", { class: "fz-perf-spacer" }),
        scanNote(scanned),
        scanButton(scanned, { label: "Scan for details" })
      ),
      h("div", { class: "fz-perf-list" }, withTabs.map(e => siteRow(model, scanned, e))),
      embedded.length &&
        section(
          "Inside other pages",
          h("p", {
            class: "fz-hint fz-perf-intro",
            text: "Sites that only show inside the pages you have open: ads, embedded videos, sign-in and chat boxes. They go away with the pages that show them.",
          }),
          h("div", { class: "fz-perf-list" }, embedded.map(e => siteRow(model, scanned, e)))
        ),
    ];
  }

  function siteStatus(e, model) {
    const badges = [];
    if (e.memory >= HEAVY_SITE || (e.memory >= 300 * MB && e.memory >= model.latest.total * HEAVY_SHARE)) {
      badges.push(badge("serious", "Heavy", "Uses much more memory than most sites"));
    }
    const g = growthOf(e.key);
    if (g && g.delta >= GROWTH_BYTES && g.delta >= g.from * GROWTH_SHARE) {
      badges.push(badge("serious", `+${bytes(g.delta)}`, `Grew by ${bytes(g.delta)} in ${minutes(g.ms)}`));
    }
    const cpu = recentCpu(e.key);
    if (cpu != null && cpu >= busyCpu()) {
      badges.push(badge("warning", "Busy", `Uses ${percent(cpu)} of the CPU`));
    }
    return badges;
  }

  function siteRow(model, scanned, e, { compact = false } = {}) {
    const key = e.key;
    const expanded = !compact && open.has(key);
    const first = e.tabs[0] ?? e.hosts[0];
    const meta = [
      e.tabs.length ? plural(e.tabs.length, "tab") : e.hosts.length ? `inside ${[...new Set(e.hosts.map(t => (t.isPrivate ? "a private tab" : hostOf(t.url))))].slice(0, 3).join(", ")}` : "no tabs",
      e.cpu != null && e.cpu >= 0.5 ? `CPU ${percent(e.cpu)}` : null,
    ]
      .filter(Boolean)
      .join(" · ");
    const row = h(
      "div",
      { class: "fz-perf-row", "data-open": expanded },
      h(
        "div",
        {
          class: "fz-perf-row-main",
          role: "button",
          tabindex: "0",
          "aria-expanded": String(expanded),
          onclick: () => {
            if (compact) {
              goPage("sites", key);
              return;
            }
            if (open.has(key)) {
              open.delete(key);
            } else {
              open.add(key);
            }
            render();
          },
          onkeydown: ev => {
            if (ev.key === "Enter" || ev.key === " ") {
              ev.preventDefault();
              ev.currentTarget.click();
            }
          },
        },
        iconImg(e.tabs[0] ? first.icon : DEFAULT_FAVICON),
        h(
          "div",
          { class: "fz-perf-row-text" },
          h("span", { class: "fz-perf-row-title" }, e.label, ...siteStatus(e, model)),
          h("span", { class: "fz-hint", text: meta })
        ),
        sparkline(seriesOf(key), { label: e.label, onClick: () => openChart(key) }),
        h("span", { class: "fz-perf-value", text: bytes(e.memory) }),
        !compact && h("span", { class: "fz-perf-chevron", "aria-hidden": "true" })
      )
    );
    if (expanded) {
      row.append(siteDetails(model, scanned, e));
    }
    return row;
  }

  // A page without a host (data:, about:, file:) by its kind, not its whole address.
  const hostOf = url => {
    try {
      const uri = Services.io.newURI(url);
      return uri.host || (uri.scheme === "data" ? "a page made by a script" : uri.scheme === "about" ? url.split(/[?#]/)[0] : `a ${uri.scheme}: page`);
    } catch {
      return url.slice(0, 40);
    }
  };

  // A tab's memory and CPU, from the newest sample: nothing new is measured.
  // Firefox runs a site's tabs in a few processes, so a tab alone in its
  // process gets that process's numbers; tabs sharing one get the shared
  // numbers, marked as such. After a scan, the scan's exact memory of the tab.
  function tabUsage(t, siblings, scanned) {
    if (!siblings) {
      return [];
    }
    if (!t.loaded) {
      return [h("span", { class: "fz-perf-value", text: "Unloaded", title: "Not in memory: it loads again when you open it" })];
    }
    const proc = FzPerformance.latest()?.processes.find(p => p.pid === t.pid);
    const exact = scanned?.tabBytes.get(t.tab);
    if (!proc && exact == null) {
      return [];
    }
    const others = siblings.filter(x => x !== t && x.loaded && x.pid === t.pid).length;
    const shared = others > 0;
    const sharedTitle = `Shares its process with ${plural(others, "other tab")} of this site: the numbers are for all of them`;
    return [
      shared && exact == null ? h("span", { class: "fz-perf-tab-shared", text: "shared", title: sharedTitle }) : null,
      proc?.cpu != null
        ? h("span", { class: "fz-perf-tab-cpu", text: `CPU ${percent(proc.cpu)}`, title: shared ? sharedTitle : "" })
        : null,
      h("span", {
        class: "fz-perf-value",
        text: bytes(exact ?? proc.memory),
        title: exact != null ? "This tab's own memory, from the scan" : shared ? sharedTitle : "",
      }),
    ];
  }

  function siteDetails(model, scanned, e) {
    const data = scanned?.siteParts.get(e.key);
    const parts = data?.parts;
    const details = h("div", { class: "fz-perf-details" });
    const actions = h(
      "div",
      { class: "fz-perf-actions" },
      e.tabs.length > 0 && canUnload(e.tabs) && button(e.tabs.length > 1 ? "Unload tabs" : "Unload tab", () => unloadTabs(e.tabs), { title: "Free their memory. They stay in place and reload when you open them." }),
      e.tabs.length > 0 && button(e.tabs.length > 1 ? "Reload tabs" : "Reload", () => reloadTabs(e.tabs), { title: "Start the pages fresh: frees memory a page kept piling up." }),
      recordButton(e)
    );
    const recorded = FzPerformance.lastRecording();
    if (recorded?.key === e.key) {
      details.append(recordingPanel(recorded, e));
    }

    if (parts) {
      const order = FzPerformance.PAGE_PARTS.map(p => p.id);
      // Scaled to the process memory: what the reports don't break down goes
      // to "Firefox's engine".
      const counted = Object.values(parts).reduce((a, b) => a + b, 0);
      const list = FzPerformance.PAGE_PARTS.map(p => ({ id: p.id, label: p.label, hint: p.hint, value: parts[p.id] ?? 0 }));
      const other = list.find(p => p.id === "other");
      other.value += Math.max(0, e.memory - counted);
      const picked = pickedPart.get(e.key);
      details.append(
        h("div", { class: "fz-perf-detail-title" }, "What it's made of", h("span", { class: "fz-perf-detail-note", text: picked ? "" : "Click a part for details" })),
        segmentedBar(list, {
          order,
          label: `${e.label}'s memory`,
          picked,
          onPick: id => {
            if (pickedPart.get(e.key) === id) {
              pickedPart.delete(e.key);
            } else {
              pickedPart.set(e.key, id);
            }
            render();
          },
        })
      );
      if (picked) {
        details.append(partPanel(e, data, list.find(p => p.id === picked), Math.max(0, e.memory - counted), list));
      }
      details.append(scanChanges(e, scanned));
    } else {
      details.append(h("p", { class: "fz-hint", text: "Scan for details to see each tab's exact memory and what this site's memory is made of." }));
    }

    const tabs = e.tabs.length ? e.tabs : e.hosts;
    if (tabs.length) {
      details.append(
        ...[
          h("div", { class: "fz-perf-detail-title", text: e.tabs.length ? "Tabs" : "Shown inside" }),
          h(
            "ul",
            { class: "fz-perf-tabs-list" },
            tabs.map(t =>
              h(
                "li",
                {},
                iconImg(t.icon, "fz-perf-icon fz-perf-icon-small"),
                h("span", { class: "fz-perf-tab-title", text: t.title, title: t.isPrivate ? "" : t.url }),
                t.tab.selected ? badge("good", "Open", "The tab showing in its window") : null,
                t.audio ? badge("good", "Sound") : null,
                ...tabUsage(t, e.tabs.length ? e.tabs : null, scanned),
                h("button", { type: "button", class: "fz-link", text: "Show", onclick: () => showTab(t) })
              )
            )
          ),
          // After a scan a tab shows its page alone, so tabs add up to less
          // than the site: say why.
          e.tabs.some(t => scanned?.tabBytes.has(t.tab)) &&
            h("p", {
              class: "fz-hint fz-perf-detail-note",
              text: `A tab's memory from the scan is its page alone. The site's ${bytes(e.memory)} also counts what its ${e.pids.size > 1 ? "processes need" : "process needs"} to run (Firefox's engine, script data its pages share), so the tabs add up to less.`,
            }),
        ].filter(Boolean)
      );
    }
    details.append(actions);
    return details;
  }

  // ---- what changed between two scans ----

  const CHANGE_MIN = 5 * 1024 * 1024;
  const signed = n => `${n >= 0 ? "+" : "−"}${bytes(Math.abs(n))}`;

  // A site's parts and items in one scan, over the given processes.
  function scanTotals(scan, pids) {
    const parts = {};
    const items = {};
    for (const pid of pids) {
      const p = scan.processes.get(pid);
      for (const [k, v] of Object.entries(p?.parts ?? {})) {
        parts[k] = (parts[k] ?? 0) + v;
      }
      for (const [part, list] of Object.entries(p?.items ?? {})) {
        for (const [k, v] of Object.entries(list)) {
          const into = (items[part] ??= {});
          into[k] = (into[k] ?? 0) + v;
        }
      }
    }
    return { parts, items };
  }

  // "Since the last scan: Scripts +180 MB, Removed elements still kept +40 MB".
  // Only the site's processes that were in both scans, so a restarted
  // process doesn't look like a leak.
  function scanChanges(e, scanned) {
    const box = h("div", { class: "fz-perf-changes" });
    const prev = FzPerformance.previousScan();
    if (!prev) {
      box.append(h("p", { class: "fz-hint", text: "Scan again later to see what changed in between: growing parts stand out." }));
      return box;
    }
    // The same process in both: a process ID Windows gave again to another
    // site's process doesn't count.
    const same = pid => {
      const a = prev.processes.get(pid)?.key;
      const b = scanned.scan.processes.get(pid)?.key;
      return prev.processes.has(pid) && scanned.scan.processes.has(pid) && (!a || !b || a === b);
    };
    const pids = [...e.pids].filter(same);
    const title = h("div", { class: "fz-perf-detail-title" }, "Since the last scan", h("span", { class: "fz-perf-detail-note", text: `scanned ${Math.max(1, Math.round((scanned.scan.t - prev.t) / 60000))} min before this one` }));
    if (!pids.length) {
      box.append(title, h("p", { class: "fz-hint", text: "Its pages were in another process back then, so the scans can't be compared." }));
      return box;
    }
    const a = scanTotals(prev, pids);
    const b = scanTotals(scanned.scan, pids);
    const changes = [];
    for (const part of FzPerformance.PAGE_PARTS) {
      const d = (b.parts[part.id] ?? 0) - (a.parts[part.id] ?? 0);
      if (Math.abs(d) < CHANGE_MIN) {
        continue;
      }
      // The item behind most of it, when one is.
      let main = null;
      const keys = new Set([...Object.keys(a.items[part.id] ?? {}), ...Object.keys(b.items[part.id] ?? {})]);
      for (const k of keys) {
        const di = (b.items[part.id]?.[k] ?? 0) - (a.items[part.id]?.[k] ?? 0);
        if (Math.sign(di) === Math.sign(d) && Math.abs(di) >= Math.abs(d) / 2 && (!main || Math.abs(di) > Math.abs(main.d))) {
          main = { id: k, d: di };
        }
      }
      changes.push({ id: part.id, label: part.label, d, main, slot: FzPerformance.PAGE_PARTS.indexOf(part) + 1 });
    }
    changes.sort((x, y) => y.d - x.d);
    const orphans = (b.items.content?.orphans ?? 0) - (a.items.content?.orphans ?? 0);
    const leak = orphans >= CHANGE_MIN;
    const total = Object.values(b.parts).reduce((x, y) => x + y, 0) - Object.values(a.parts).reduce((x, y) => x + y, 0);
    // Per tab: its page in both scans (same process, same window), or new.
    const pageIn = (scan, t) => scan.processes.get(t.pid)?.windows?.get(t.outerId)?.bytes;
    let newTabs = 0;
    let topTab = null;
    for (const t of e.tabs) {
      const before = pids.includes(t.pid) ? pageIn(prev, t) : undefined;
      const after = pageIn(scanned.scan, t);
      if (after == null) {
        continue;
      }
      if (before == null) {
        newTabs++;
      } else if (!topTab || after - before > topTab.d) {
        topTab = { t, d: after - before };
      }
    }
    const growthNote = () => {
      if (newTabs) {
        return `It grew ${bytes(total)} in between, with ${plural(newTabs, "new tab")} since: new tabs need their own memory.`;
      }
      if (topTab && topTab.d >= 50 * 1024 * 1024 && e.tabs.length > 1) {
        return `It grew ${bytes(total)} in between, ${bytes(topTab.d)} of it in ${topTab.t.isPrivate ? "a private tab" : `“${topTab.t.title}”`}. If it keeps growing while you aren't doing more on it, reloading that tab frees it.`;
      }
      return `It grew ${bytes(total)} in between. If it keeps growing while you aren't doing more on it, reloading frees it.`;
    };
    box.append(title);
    if (!changes.length && !leak) {
      box.append(h("p", { class: "fz-hint", text: `Hardly anything changed (${signed(total)}).` }));
      return box;
    }
    const item = (label, d, note, attrs = {}) =>
      h(
        "li",
        attrs,
        h("span", { class: "fz-perf-change-label", text: label }),
        h("span", { class: "fz-perf-change-value", "data-dir": d > 0 ? "up" : "down", text: signed(d) }),
        note && h("span", { class: "fz-hint", text: note })
      );
    box.append(
      ...[
        h(
          "ul",
          { class: "fz-perf-change-list" },
          changes.map(c =>
            item(c.label, c.d, c.main && c.main.id !== "orphans" ? `mostly ${(FzPerformance.ITEM[c.main.id]?.[0] ?? c.main.id).toLowerCase()}` : "", { "data-slot": String(c.slot) })
          ),
          leak && item(FzPerformance.ITEM.orphans[0], orphans, "", { "data-status": "serious" })
        ),
        leak
          ? h("p", {
              class: "fz-hint fz-perf-change-note",
              "data-status": "serious",
              text: "Removed elements still kept grew: the page is probably leaking memory. Reloading it frees that.",
            })
          : total >= 50 * 1024 * 1024 &&
              h("p", { class: "fz-hint fz-perf-change-note", text: growthNote() }),
      ].filter(Boolean)
    );
    return box;
  }

  // ---- recording a site ----

  function recordButton(e) {
    const rec = FzPerformance.recording();
    if (rec) {
      const left = Math.max(0, Math.ceil((rec.started + rec.seconds * 1000 - Date.now()) / 1000));
      return button(rec.key !== e.key ? `Record ${RECORD_SECONDS} s` : left ? `Recording… ${left} s` : "Reading the recording…", () => {}, {
        disabled: true,
        title: rec.key !== e.key ? `Recording ${rec.label}…` : "",
      });
    }
    const again = FzPerformance.lastRecording()?.key === e.key;
    return button(again ? "Record again" : `Record ${RECORD_SECONDS} s`, () => runRecord(e), {
      title: `Records what this site does for ${RECORD_SECONDS} seconds with Firefox's profiler, then shows where its CPU time went. Firefox may be a little slower while it records. Use the site as usual meanwhile.`,
    });
  }

  const seconds = ms => (ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`);

  // Where a site's CPU time went while recording.
  function recordingPanel(r, e, where = "") {
    const sum = r.summary;
    const panel = h("div", { class: "fz-perf-part fz-perf-recording", "data-new": fresh(`${where}rec:${e.key}:${r.t}`) });
    const busyShare = share(sum.busyMs, r.seconds * 1000);
    panel.append(
      h(
        "div",
        { class: "fz-perf-part-head" },
        h(
          "div",
          { class: "fz-perf-row-text" },
          h("strong", { text: `Recorded ${ago(r.t)}: ${seconds(sum.busyMs)} of CPU time in ${r.seconds} s` }),
          h("span", {
            class: "fz-hint",
            text:
              sum.busyMs < 100
                ? "It hardly did anything while recording: nothing slow here right then."
                : `${busyShare >= 100 ? `${(busyShare / 100).toFixed(1)} CPU cores` : `${percent(busyShare)} of one CPU core`}` +
                  `${busyShare >= 50 ? ", a lot for a page" : ""}. What it spent that time on:`,
          })
        )
      )
    );
    if (sum.busyMs >= 100) {
      panel.append(
        segmentedBar(
          sum.kinds.map(k => ({ id: k.label, label: k.label, value: k.ms })),
          { order: WORK_KINDS, label: "Where its CPU time went", format: seconds }
        )
      );
      if (sum.scripts.length) {
        const max = Math.max(1, ...sum.scripts.map(x => x.ms));
        panel.append(
          h("div", { class: "fz-perf-detail-title", text: "Busiest scripts" }),
          h(
            "ul",
            { class: "fz-perf-items" },
            sum.scripts.map(x =>
              h(
                "li",
                {},
                h(
                  "div",
                  { class: "fz-perf-item-text" },
                  h("span", { class: "fz-perf-item-label", text: x.label }),
                  h("span", {
                    class: "fz-hint",
                    text: x.kind === "extension" ? "Extension" : x.kind === "firefox" ? "Firefox's code in the page" : x.host,
                  })
                ),
                h("span", { class: "fz-perf-meter", "aria-hidden": "true" }, h("span", { style: { width: `${Math.max(2, share(x.ms, max))}%` } })),
                h("span", { class: "fz-perf-value", text: `${seconds(x.ms)} · ${percent(share(x.ms, sum.busyMs))}` })
              )
            )
          ),
          h("p", { class: "fz-hint fz-perf-detail-note", text: "A script's time includes the work it caused, like layout and clean-up." })
        );
      }
    }
    panel.append(
      h(
        "div",
        { class: "fz-perf-actions" },
        button("Open in Firefox Profiler", openRecording, {
          title: "Every detail of the recording, in profiler.firefox.com. The recording stays on your computer unless you choose to upload it there.",
        }),
        button("Remove", () => FzPerformance.clearRecording(), {
          title: "Removes this recording and frees the memory it keeps.",
        })
      )
    );
    return panel;
  }

  // ---- report ----

  function copyReport() {
    const model = buildModel();
    if (!model) {
      return;
    }
    const scanned = scanFor(model);
    const nameOf = e => (e.private ? "A private site" : e.label);
    const ram = FzPerformance.systemMemory();
    const lines = [];
    let version = "";
    try {
      version = ChromeUtils.importESModule("chrome://userscripts/content/firefox-zen-update.sys.mjs").FzUpdate.status().version ?? "";
    } catch {}
    let os = Services.appinfo.OS;
    try {
      os = `${Services.sysinfo.getProperty("name")} ${Services.sysinfo.getProperty("version")}`;
    } catch {}
    lines.push(`Firefox-Zen Performance report, ${new Date().toLocaleString()}`);
    lines.push(`Firefox ${Services.appinfo.version}${version ? `, Firefox-Zen ${version}` : ""}, ${os}${ram ? `, ${bytes(ram)} RAM` : ""}`);
    lines.push(
      `Firefox is using ${bytes(model.latest.total)}${ram ? ` (${percent(share(model.latest.total, ram))} of RAM)` : ""}` +
        `${model.latest.cpu != null ? `, CPU ${percent(model.latest.cpu)}` : ""}, ${plural(model.tabs.length, "tab")}${model.unloaded ? ` (${model.unloaded} unloaded)` : ""}`
    );
    lines.push("", "Where it goes:");
    for (const g of model.groups) {
      lines.push(`  ${g.label}: ${bytes(g.memory)}`);
    }
    lines.push("", "Sites (memory per process; tabs sharing a process are counted once):");
    for (const e of model.sites) {
      const g = growthOf(e.key);
      const cpu = recentCpu(e.key);
      lines.push(
        `  ${nameOf(e)}: ${bytes(e.memory)}` +
          `${e.tabs.length ? `, ${plural(e.tabs.length, "tab")}` : ", inside other pages"}` +
          `${cpu != null && cpu >= 0.5 ? `, CPU ${percent(cpu)}` : ""}` +
          `${g && Math.abs(g.delta) >= 20 * MB ? `, ${g.delta > 0 ? "+" : "-"}${bytes(Math.abs(g.delta))} in ${minutes(g.ms)}` : ""}`
      );
      // Which tabs share a process, so nobody adds them up twice.
      const procs = model.latest.processes.filter(p => e.pids.has(p.pid)).sort((a, b) => b.memory - a.memory);
      if (procs.length > 1 || e.tabs.length > 1) {
        const parts = procs.map(p => {
          const n = e.tabs.filter(t => t.pid === p.pid).length;
          const own = e.tabs.filter(t => t.pid === p.pid && scanned?.tabBytes.has(t.tab)).map(t => bytes(scanned.tabBytes.get(t.tab)));
          const who = n > 1 ? `${n} tabs share it` : n === 1 ? "1 tab" : "frames in other pages";
          return `${bytes(p.memory)} (${who}${own.length ? `; own page${own.length > 1 ? "s" : ""} ${own.join(" + ")}` : ""})`;
        });
        lines.push(`    ${plural(procs.length, "process", "processes")}: ${parts.join(", ")}`);
      }
    }
    lines.push("", "Firefox and its helpers:");
    for (const e of model.rest) {
      lines.push(`  ${e.label}: ${bytes(e.memory)}${e.cpu != null && e.cpu >= 0.5 ? `, CPU ${percent(e.cpu)}` : ""}`);
    }
    if (scanned?.extensions?.length) {
      lines.push("", `Extensions (scanned ${ago(scanned.scan.t)}):`);
      for (const x of scanned.extensions.filter(x => !x.builtIn)) {
        lines.push(`  ${x.name}: ${bytes(x.total)}`);
      }
    }
    const tips = findInsights(model, scanned).filter(i => !i.site?.private);
    if (tips.length) {
      lines.push("", "Worth a look:");
      for (const i of tips) {
        lines.push(`  - ${i.title}`);
      }
    }
    Cc["@mozilla.org/widget/clipboardhelper;1"].getService(Ci.nsIClipboardHelper).copyString(lines.join("\n"));
    copiedAt = Date.now();
    render();
  }

  // One part of a site's memory, opened from its bar: what it's made of, in
  // plain words, with what to do about it.
  function partPanel(e, data, part, uncounted, list) {
    const total = list.reduce((a, p) => a + p.value, 0);
    const panel = h(
      "div",
      {
        class: "fz-perf-part",
        "data-slot": String(FzPerformance.PAGE_PARTS.findIndex(p => p.id === part.id) + 1),
        "data-new": fresh(`part:${e.key}:${part.id}`),
      },
      h(
        "div",
        { class: "fz-perf-part-head" },
        h("strong", { text: part.label }),
        h("span", { class: "fz-perf-value", text: bytes(part.value) }),
        h("span", { class: "fz-hint", text: `${percent(share(part.value, total))} of ${e.label}` }),
        h("button", {
          type: "button",
          class: "fz-perf-part-close",
          title: "Close",
          "aria-label": "Close",
          onclick: () => {
            pickedPart.delete(e.key);
            render();
          },
        })
      ),
      h("p", { class: "fz-hint", text: part.hint })
    );

    // The kinds of memory in this part, biggest first.
    const items = Object.entries(data.items[part.id] ?? {}).map(([id, n]) => {
      const [label, hint] = FzPerformance.ITEM[id] ?? [id, ""];
      return { id, label, hint, value: n };
    });
    if (part.id === "other" && uncounted > 0) {
      items.push({
        id: "baseline",
        label: "Process basics",
        hint: "Firefox's own code and what every process needs to run, not listed in the reports",
        value: uncounted,
      });
    }
    const itemList = rows => {
      const max = Math.max(1, ...rows.map(r => r.value));
      return h(
        "ul",
        { class: "fz-perf-items" },
        rows.map(r =>
          h(
            "li",
            { "data-status": r.status ?? null },
            h(
              "div",
              { class: "fz-perf-item-text" },
              h("span", { class: "fz-perf-item-label" }, r.icon ? iconImg(r.icon, "fz-perf-icon fz-perf-icon-small") : null, r.label, ...(r.badges ?? [])),
              r.hint ? h("span", { class: "fz-hint", text: r.hint }) : null
            ),
            h("span", { class: "fz-perf-meter", "aria-hidden": "true" }, h("span", { style: { width: `${Math.max(2, share(r.value, max))}%` } })),
            h("span", { class: "fz-perf-value", text: bytes(r.value) })
          )
        )
      );
    };

    const tips = [];
    if (part.id === "images") {
      const images = Object.values(data.images).sort((a, b) => b.bytes - a.bytes);
      if (images.length) {
        const top = images.slice(0, 10);
        panel.append(
          h("div", { class: "fz-perf-detail-title", text: `Biggest pictures (${images.length} in all)` }),
          itemList(
            top.map(i => ({
              label: i.name,
              hint: [i.size, i.host].filter(Boolean).join(" · "),
              value: i.bytes,
              badges: i.used ? [] : [badge("good", "Off screen", "Kept ready in case it shows again")],
            }))
          )
        );
      } else {
        panel.append(h("p", { class: "fz-hint", text: "No pictures are decoded right now." }));
      }
    } else if (part.id === "extensions") {
      const exts = Object.entries(data.extensions).sort((a, b) => b[1] - a[1]);
      panel.append(
        exts.length
          ? itemList(exts.map(([name, n]) => ({ label: name, value: n, icon: addonIcon(idOfExtension(name)) })))
          : h("p", { class: "fz-hint", text: "No extension scripts run in this site's pages." }),
        h("div", { class: "fz-perf-actions" }, button("All extensions", () => goPage("extensions")))
      );
    } else if (items.length) {
      items.sort((a, b) => b.value - a.value);
      for (const r of items) {
        if (r.id === "orphans" && r.value >= 5 * MB) {
          r.status = "serious";
          r.badges = [badge("serious", "Possible leak")];
        }
      }
      panel.append(itemList(items));
    }

    // Where on the page: the main page and the frames inside it.
    const frames = Object.entries(data.frames).sort((a, b) => b[1] - a[1]);
    if (["scripts", "content", "layout"].includes(part.id) && frames.length > 1) {
      panel.append(
        h("div", { class: "fz-perf-detail-title", text: "By page and frame" }),
        h("p", { class: "fz-hint", text: "Scripts, content and styles together, for each page and each frame inside it (embedded players, ads, sign-in boxes)." }),
        itemList(frames.slice(0, 8).map(([host, n]) => ({ label: host, value: n })))
      );
    }

    const item = id => (data.items[part.id] ?? {})[id] ?? 0;
    if (part.id === "content" && item("orphans") >= 5 * MB) {
      tips.push("Elements the page removed are still kept in memory. That's a common leak; reloading the page frees them.");
    }
    if (part.id === "scripts" && part.value >= 200 * MB) {
      tips.push("Web apps that stay open for long keep more and more data. Reloading starts them fresh.");
    }
    if (part.id === "scripts" && item("garbage") >= part.value * 0.25) {
      tips.push("A good part of this is already freed; Firefox gives it back on its own.");
    }
    if (part.id === "media" && part.value >= 100 * MB) {
      tips.push("Video kept ready to play. Pausing or closing the video frees it.");
    }
    if (part.id === "images" && part.value >= 100 * MB) {
      tips.push("Long feeds keep many pictures. Reloading or unloading the tab frees them.");
    }
    if (part.id === "other") {
      tips.push("Every site's process has this cost. Several tabs of the same site often share one process, so it's paid once.");
    }
    for (const t of tips) {
      panel.append(h("p", { class: "fz-perf-tip-line", text: t }));
    }
    return panel;
  }

  // Scan results name extensions in pages by name; their icons need the id.
  function idOfExtension(name) {
    for (const x of FzPerformance.lastScan()?.extensions.values() ?? []) {
      if (x.name === name) {
        return x.id;
      }
    }
    return name;
  }

  // ---- Extensions ----

  function buildExtensions(model, scanned) {
    const process = model.byKey.get("extensions");
    const ownPages = (scanned?.extensions ?? []).reduce((n, x) => n + x.background, 0);
    const head = h(
      "div",
      { class: "fz-perf-toolbar" },
      h("span", {
        class: "fz-hint",
        text: !process
          ? ""
          : scanned
            ? `The extensions process uses ${bytes(process.memory)}: ${bytes(ownPages)} in extensions' own pages, ${bytes(Math.max(0, process.memory - ownPages))} shared (Firefox's engine and what they use together)`
            : `The extensions process uses ${bytes(process.memory)}`,
      }),
      h("span", { class: "fz-perf-spacer" }),
      scanNote(scanned),
      scanButton(scanned)
    );
    if (!scanned) {
      return [
        head,
        emptyCard(
          "Scan to see each extension",
          "A scan counts what every extension uses: in its own background page, and with the scripts it runs inside the pages you have open. It takes a moment.",
          scanButton(null)
        ),
      ];
    }
    const yours = scanned.extensions.filter(x => !x.builtIn);
    const builtIn = scanned.extensions.filter(x => x.builtIn);
    const max = Math.max(1, ...scanned.extensions.map(x => x.total));
    const row = x => {
      const key = `ext:${x.id}`;
      const expanded = open.has(key);
      const sites = Object.entries(x.pages).sort((a, b) => b[1] - a[1]);
      const el = h(
        "div",
        { class: "fz-perf-row", "data-open": expanded },
        h(
          "div",
          {
            class: "fz-perf-row-main",
            role: "button",
            tabindex: "0",
            "aria-expanded": String(expanded),
            onclick: () => {
              if (expanded) {
                open.delete(key);
              } else {
                open.add(key);
              }
              render();
            },
          },
          iconImg(addonIcon(x.id)),
          h(
            "div",
            { class: "fz-perf-row-text" },
            h("span", { class: "fz-perf-row-title" }, x.name, !x.builtIn && x.total >= HEAVY_EXTENSION ? badge("serious", "Heavy") : null),
            h("span", {
              class: "fz-hint",
              text: [
                x.background ? `Own page ${bytes(x.background)}` : "No background page",
                sites.length ? `in ${plural(sites.length, "site")} ${bytes(x.inPages)}` : "not in any open page",
              ].join(" · "),
            })
          ),
          h("span", { class: "fz-perf-meter", "aria-hidden": "true" }, h("span", { style: { width: `${Math.max(2, share(x.total, max))}%` } })),
          h("span", { class: "fz-perf-value", text: bytes(x.total) }),
          h("span", { class: "fz-perf-chevron", "aria-hidden": "true" })
        )
      );
      if (expanded) {
        el.append(
          h(
            "div",
            { class: "fz-perf-details" },
            h("p", {
              class: "fz-hint",
              text: x.background
                ? `Its own page (background, popups, sidebars) uses ${bytes(x.background)}.`
                : "It has no background page of its own.",
            }),
            sites.length
              ? h(
                  "ul",
                  { class: "fz-perf-tabs-list" },
                  sites.map(([site, n]) => h("li", {}, h("span", { class: "fz-perf-tab-title", text: site || "Unknown site" }), h("span", { class: "fz-perf-value", text: bytes(n) })))
                )
              : h("p", { class: "fz-hint", text: "None of its scripts run in the pages open now." }),
            h(
              "div",
              { class: "fz-perf-actions" },
              button("Manage in Add-ons", () => {
                window.FirefoxZenLibrary?.close();
                BrowserAddonUI?.openAddonsMgr?.(`addons://detail/${encodeURIComponent(x.id)}`);
              })
            )
          )
        );
      }
      return el;
    };
    return [
      head,
      yours.length
        ? h("div", { class: "fz-perf-list" }, yours.map(row))
        : emptyCard("No extensions of yours", "Only Firefox's built-in ones are running."),
      h("p", {
        class: "fz-hint fz-perf-intro",
        text: "What an extension does inside a page is partly counted with the page: its numbers there are the least it uses.",
      }),
      builtIn.length &&
        h(
          "details",
          { class: "fz-perf-fold" },
          h("summary", {}, `Built into Firefox (${builtIn.length}) · ${bytes(builtIn.reduce((a, x) => a + x.total, 0))}`),
          h("div", { class: "fz-perf-list" }, builtIn.map(row))
        ),
    ];
  }

  // ---- Firefox-Zen ----

  function buildFirefoxZen(model, scanned) {
    const scripts = FzPerformance.lastScripts();
    const firefox = model.byKey.get("firefox");
    const busy = FzPerformance.measuring() || FzPerformance.scanning();
    const measure = button(busy ? "Measuring…" : scripts ? "Measure again" : "Measure", runMeasure, {
      primary: !scripts,
      disabled: busy,
      title: "Counts Firefox-Zen's scripts, interface and icons. Firefox pauses for a moment while it counts.",
    });
    const intro = h("p", {
      class: "fz-hint fz-perf-intro",
      text:
        "Firefox-Zen runs inside the Firefox window, so its memory is part of what the Firefox window uses" +
        (firefox ? ` (${bytes(firefox.memory)} now)` : "") +
        ". Measuring pauses Firefox for a moment, longer when it uses a lot of memory.",
    });
    if (!scripts || !scanned) {
      return [
        emptyCard("How much is Firefox-Zen?", "Measure to see what Firefox-Zen's scripts, interface and icons take, feature by feature.", measure),
        intro,
      ];
    }

    // Per feature: a window script and its module are one.
    const features = new Map();
    for (const [url, v] of Object.entries(scripts.files)) {
      const f = featureOf(url, scripts.modsPrefix);
      const e = features.get(f.key) ?? { ...f, held: 0, code: 0 };
      e.held += v.held;
      e.code += v.code;
      features.set(f.key, e);
    }
    const list = [...features.values()].sort((a, b) => b.held - a.held);
    const ours = list.filter(f => !f.mod);
    const mods = list.filter(f => f.mod);
    const scriptBytes = ours.reduce((a, f) => a + f.held, 0);
    const modBytes = mods.reduce((a, f) => a + f.held, 0);
    const ui = interfaceEstimate(scanned.scan);
    const icons = scanned.scan.firefoxZen.icons;
    const total = scriptBytes + modBytes + ui + icons;

    const order = ["scripts", "mods", "interface", "icons"];
    const parts = [
      { id: "scripts", label: "Scripts & data", value: scriptBytes, hint: "Firefox-Zen's code and what it keeps in memory" },
      { id: "mods", label: "Mods", value: modBytes, hint: "The mods you turned on" },
      { id: "interface", label: "Interface (about)", value: ui, hint: "Its share of the window's elements and styles: the footer, sidebar parts, menus. Not counting this Library." },
      { id: "icons", label: "Icons", value: icons, hint: "Its icons, drawn and kept ready" },
    ];
    const max = Math.max(1, ...list.map(f => f.held));
    return [
      h(
        "section",
        { class: "fz-perf-section fz-perf-summary" },
        h(
          "div",
          { class: "fz-perf-hero" },
          h("span", { class: "fz-perf-hero-label", text: "Firefox-Zen uses about" }),
          h("span", { class: "fz-perf-hero-value", text: bytes(total) }),
          h(
            "span",
            { class: "fz-hint" },
            [
              firefox && `${percent(share(total, firefox.memory))} of the Firefox window`,
              `${percent(share(total, model.latest.total))} of all of Firefox`,
              `measured ${ago(scripts.t)}, Firefox paused ${(scripts.paused / 1000).toFixed(1)} s`,
            ]
              .filter(Boolean)
              .join(" · ")
          )
        ),
        segmentedBar(parts, { order, tall: true, label: "Firefox-Zen's memory" }),
        h("div", { class: "fz-perf-actions" }, measure)
      ),
      section(
        "By feature",
        h("p", { class: "fz-hint fz-perf-intro", text: "What each feature's scripts keep in memory: their code, plus the data only they hold." }),
        h(
          "div",
          { class: "fz-perf-list" },
          ours.map(f =>
            h(
              "div",
              { class: "fz-perf-row fz-perf-row-static" },
              h(
                "div",
                { class: "fz-perf-row-main" },
                h(
                  "div",
                  { class: "fz-perf-row-text" },
                  h("span", { class: "fz-perf-row-title", text: f.label }),
                  h("span", { class: "fz-hint", text: `Code ${bytes(f.code)} · data ${bytes(Math.max(0, f.held - f.code))}` })
                ),
                h("span", { class: "fz-perf-meter", "aria-hidden": "true" }, h("span", { style: { width: `${Math.max(2, share(f.held, max))}%` } })),
                h("span", { class: "fz-perf-value", text: bytes(f.held) })
              )
            )
          )
        )
      ),
      mods.length &&
        section(
          "Mods",
          h(
            "div",
            { class: "fz-perf-list" },
            mods.map(f =>
              h(
                "div",
                { class: "fz-perf-row fz-perf-row-static" },
                h(
                  "div",
                  { class: "fz-perf-row-main" },
                  h("div", { class: "fz-perf-row-text" }, h("span", { class: "fz-perf-row-title", text: f.label.replace(/^Mod: /, "") })),
                  h("span", { class: "fz-perf-meter", "aria-hidden": "true" }, h("span", { style: { width: `${Math.max(2, share(f.held, max))}%` } })),
                  h("span", { class: "fz-perf-value", text: bytes(f.held) })
                )
              )
            )
          )
        ),
      intro,
    ];
  }

  // ---- wiring ----

  const observer = {
    observe(_s, topic) {
      if (topic === "nsPref:changed") {
        if (!FzPerformance.enabled()) {
          open.clear();
          pickedPart.clear();
          lastError = null;
        }
      }
      queueRender();
    },
  };
  Services.obs.addObserver(observer, FzPerformance.SAMPLE_TOPIC);
  Services.obs.addObserver(observer, FzPerformance.SCAN_TOPIC);
  Services.prefs.addObserver(FzPerformance.PREFS.enabled, observer);
  // Restored from minimized: the checks pick their usual pace back up.
  window.addEventListener("sizemodechange", () => FzPerformance.wake());
  window.addEventListener(
    "unload",
    () => {
      Services.obs.removeObserver(observer, FzPerformance.SAMPLE_TOPIC);
      Services.obs.removeObserver(observer, FzPerformance.SCAN_TOPIC);
      Services.prefs.removeObserver(FzPerformance.PREFS.enabled, observer);
    },
    { once: true }
  );

  window.FirefoxZenPerformance = {
    buildView,
    stopView,
    open: () => window.FirefoxZenLibrary?.open("performance"),
  };
})();
