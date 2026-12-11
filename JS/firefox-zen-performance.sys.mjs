// ==UserScript==
// @name           Firefox-Zen Performance
// @description    Shared by every window for Performance: memory and CPU per process, scans of what uses it
// ==/UserScript==

// Background module (shared by every window). The Library's Performance tab
// (JS/firefox-zen-performance.uc.js) shows what this measures.
//
// Off (firefox-zen.performance false, the default) nothing runs: no timer,
// no observer but the pref's own. On:
// - Every few seconds (.interval) one ChromeUtils.requestProcInfo(), the
//   call about:processes makes: memory and CPU time of every Firefox
//   process, with the windows each one shows. Kept for the last 30 minutes,
//   in memory only, as totals per process key (a site, Extensions, GPU...),
//   so the view can draw how each one changed. Each sample is announced on
//   SAMPLE_TOPIC.
// - scan(): the memory reports about:memory shows (nsIMemoryReporterManager
//   .getReports, every process), summed per tab, per extension and per
//   kind of memory. Only when asked: it takes a moment.
// - measureScripts(): what Firefox-Zen's own scripts hold, from a heap
//   snapshot of the main process, analyzed in a worker
//   (firefox-zen-performance.worker.js). Only when asked: saving the
//   snapshot pauses Firefox for a moment.
// - freeMemory(): what about:memory's "Minimize memory usage" does, in
//   every process, and how much that freed. Only when asked.
// - record(): Firefox's profiler for a few seconds on a site's processes,
//   summed in the worker into where the CPU time went (kinds of work,
//   scripts, extensions); openRecording() shows it in the Firefox Profiler.
//   Only when asked.
// - Alerts (.alerts, on by default): a notification when a site gets very
//   big or keeps growing, from the samples already taken. Private sites are
//   never named.
// While you're away (no input for 2 minutes, or every window minimized) the
// checks slow down to once a minute. What the checks themselves cost is
// measured too (ownCost()).
// Turning it off drops everything kept.

import { setTimeout, clearTimeout } from "resource://gre/modules/Timer.sys.mjs";

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  FzNotifications: "chrome://userscripts/content/firefox-zen-notifications.sys.mjs",
});

const BRANCH = "firefox-zen.performance";
export const PREFS = {
  enabled: BRANCH,
  interval: `${BRANCH}.interval`,
  alerts: `${BRANCH}.alerts`,
};
export const DEFAULTS = { interval: "15", alerts: true };
export const INTERVALS = ["5", "15", "30", "60"];

export const SAMPLE_TOPIC = "fz-performance-sample";
export const SCAN_TOPIC = "fz-performance-scan";

const HISTORY_MS = 30 * 60 * 1000;
// While you're away: checks at most this often.
const AWAY_INTERVAL_MS = 60 * 1000;
const IDLE_SECONDS = 120;
// Alerts: a site this big, or one that leaks (see isLeak); the same alert
// again after ALERT_AGAIN_MS at the earliest.
const ALERT_BIG = 1.5 * 2 ** 30;
const ALERT_AGAIN_MS = 60 * 60 * 1000;
// An alert goes away by itself after this, seen or not: by then its numbers
// are old (Performance has the current ones). While it shows, its numbers
// follow the checks; it goes at once when it no longer holds (the site got
// smaller or was closed).
const ALERT_TTL_MS = 15 * 60 * 1000;
const ALERT_PREFIX = "performance:";
// Leaks, from each minute's lowest memory (what's left after Firefox cleans
// up: garbage makes peaks, a leak raises the low points), kept for
// FLOORS_MS. A trend needs TREND_MIN_POINTS minutes with the same tabs.
const MINUTE = 60 * 1000;
const FLOORS_MS = 3 * 60 * MINUTE;
const TREND_MIN_POINTS = 10;
const ENVELOPE = 2;
const TREND_POINTS = 60;
// A leak: low points climbing steadily (Kendall's tau, how consistently
// later minutes sit above earlier ones; a single jump that stays scores
// about 0.5 at most), at least LEAK_PER_HOUR, LEAK_RISE in all and a
// LEAK_SHARE of where it started. Twice as much for a tab in use (the
// tab you're on, or one playing sound): it does more for real reasons.
const LEAK_TAU = 0.6;
// ...and each half of the time climbing at least this share of the pace.
const LEAK_STEADY = 0.3;
const LEAK_PER_HOUR = 400 * 2 ** 20;
const LEAK_RISE = 200 * 2 ** 20;
const LEAK_SHARE = 0.15;
const IN_USE_FACTOR = 2;
// Recording: the profiler's buffer (entries of 8 bytes, allocated as it
// fills), sampling every millisecond, only in the site's own processes
// ("pid:" thread filters: every thread there, nothing anywhere else).
const RECORD_ENTRIES = 2 ** 24;
const RECORD_INTERVAL_MS = 1;
const RECORD_FEATURES = ["js", "cpu", "stackwalk", "processcpu"];
// A "very big" alert again only once the site grew this much more.
const ALERT_BIG_AGAIN = 512 * 2 ** 20;
const WORKER_URL = "chrome://userscripts/content/firefox-zen-performance.worker.js";
// Firefox-Zen's scripts, and the fx-autoconfig loader it ships with.
const SCRIPTS_PREFIXES = ["chrome://userscripts/content/", "chrome://userchromejs/content/"];

// ---- what a process is, in plain words ----

// Groups of the overview, in the order the bar shows them.
export const GROUPS = [
  { id: "sites", label: "Websites", hint: "Pages you have open, each site in its own process" },
  { id: "firefox", label: "Firefox", hint: "The window itself (tabs, sidebar, menus, Firefox-Zen) and Firefox's own pages" },
  { id: "extensions", label: "Extensions", hint: "Extensions' background pages, popups and sidebars" },
  { id: "graphics", label: "Graphics & media", hint: "Drawing pages on screen, video and audio" },
  { id: "other", label: "Other", hint: "Network, spare processes kept ready for new tabs, and helpers" },
];

const KINDS = {
  browser: { key: "firefox", group: "firefox", label: "Firefox window", hint: "Tabs, sidebar, menus and toolbars, Firefox-Zen, and Firefox's own work (history, sessions, downloads)" },
  privilegedabout: { key: "firefox-pages", group: "firefox", label: "Firefox pages", hint: "New Tab, Settings and other about: pages" },
  privilegedmozilla: { key: "mozilla-sites", group: "sites", label: "Mozilla sites", hint: "addons.mozilla.org and other Mozilla sites" },
  extension: { key: "extensions", group: "extensions", label: "Extensions", hint: "All extensions share this process" },
  file: { key: "files", group: "sites", label: "Local files", hint: "Files opened from your computer" },
  web: { key: "web", group: "sites", label: "Shared web pages", hint: "Pages without a process of their own, like blank and loading tabs" },
  gpu: { key: "gpu", group: "graphics", label: "Graphics (GPU)", hint: "Draws pages and the window on screen" },
  rdd: { key: "media", group: "graphics", label: "Video decoding", hint: "Decodes video and audio" },
  utility: { key: "utility", group: "graphics", label: "Audio & helpers", hint: "Plays audio, and other small helpers" },
  socket: { key: "network", group: "other", label: "Network", hint: "Connections to websites" },
  preallocated: { key: "spare", group: "other", label: "Spare processes", hint: "Started early so new tabs open fast" },
  inference: { key: "ai", group: "other", label: "AI features", hint: "Firefox's local AI models" },
};

// "https://www.youtube.com^userContextId=2" → "youtube.com": the site, as
// Firefox gives each one its own process.
export function siteOfOrigin(origin) {
  const bare = String(origin ?? "").split("^")[0];
  if (bare.startsWith("moz-nullprincipal:")) {
    return "Sandboxed frames";
  }
  let host;
  try {
    host = Services.io.newURI(bare).host || bare;
  } catch {
    host = bare.replace(/^[a-z-]+:\/\//, "").split("/")[0];
  }
  try {
    return Services.eTLD.getBaseDomainFromHost(host);
  } catch {
    return host; // an IP address, localhost
  }
}

export function describeProcess(p) {
  if (p.type === "webIsolated" || p.type === "webCOOP+COEP" || (p.type === "web" && p.origin)) {
    const site = siteOfOrigin(p.origin);
    return { key: `site:${site}`, group: "sites", label: site, site, hint: "Pages of this site" };
  }
  const kind = KINDS[p.type];
  if (kind) {
    return { ...kind };
  }
  return { key: p.type || "other", group: "other", label: p.type || "Other", hint: "" };
}

// ---- state ----

let timer = null;
let running = false;
// Logical processors, for CPU as a share of the whole computer (like the
// Task Manager). sysinfo's old "cpucount" property is gone.
// Asked once, when Performance first starts.
let cores = 1;
let coresReady = null;
const countCores = async () => {
  try {
    cores = Math.max(1, (await Services.sysinfo.processInfo).count || 1);
  } catch {
    cores = 1;
  }
};
// [{ t, total, keys: { key: bytes }, cpu: { key: percent } }]
let history = [];
// The newest sample, whole: { t, total, cpu, processes: [...] }
let latest = null;
const prevCpu = new Map(); // pid → { ns, t }
// The newest scan, or null.
let lastScan = null;
// The scan before it, to show what changed.
let prevScan = null;
let scanning = null;
let lastScripts = null;
let measuring = null;
let freeing = null;
let lastFree = null;
// { key, label, started, seconds } while recording.
let recording = null;
let lastRecording = null;
// What the checks cost: main-thread milliseconds of the last few.
const costs = [];
let away = false;
let slowTimer = false; // the next check is the slow, away one
const alerted = new Map(); // alert id → { t, memory } when it was posted

const enabled = () => Services.prefs.getBoolPref(PREFS.enabled, false);

function intervalMs() {
  const s = Services.prefs.getStringPref(PREFS.interval, DEFAULTS.interval);
  return (INTERVALS.includes(s) ? Number(s) : Number(DEFAULTS.interval)) * 1000;
}

// Every browser window minimized (no window counts as away too).
function allMinimized() {
  let any = false;
  for (const win of Services.wm.getEnumerator("navigator:browser")) {
    if (win.closed) {
      continue;
    }
    if (win.windowState !== win.STATE_MINIMIZED) {
      return false;
    }
    any = true;
  }
  return any;
}

const isAway = () => away || allMinimized();
// The next check's delay: slower while you're away.
const nextDelay = () => (isAway() ? Math.max(intervalMs(), AWAY_INTERVAL_MS) : intervalMs());

const idleObserver = {
  observe(_subject, topic) {
    if (topic === "idle") {
      away = true;
      notify(SAMPLE_TOPIC);
    } else if (topic === "active") {
      away = false;
      FzPerformance.refresh();
    }
  },
};

function idleService() {
  try {
    return Cc["@mozilla.org/widget/useridleservice;1"].getService(Ci.nsIUserIdleService);
  } catch {
    return null;
  }
}

// High-resolution milliseconds (Cu isn't defined in a module).
const hrNow = () => (typeof ChromeUtils.now === "function" ? ChromeUtils.now() : Date.now());

const fmt = n => (n >= 2 ** 30 ? `${(n / 2 ** 30).toFixed(2)} GB` : `${Math.round(n / 2 ** 20)} MB`);

function notify(topic) {
  Services.obs.notifyObservers(null, topic);
}

// ---- the light monitor ----

// Loaded tabs, by the process their page is in: pid → [{ id, title, active }]
// (id: the page's outer window, the same across its own navigations;
// active: the tab you're on in a window that isn't minimized, or playing
// sound).
function openTabs() {
  const byPid = new Map();
  for (const win of Services.wm.getEnumerator("navigator:browser")) {
    if (win.closed || !win.gBrowser) {
      continue;
    }
    for (const tab of win.gBrowser.tabs) {
      const bc = tab.linkedBrowser?.browsingContext;
      const wg = bc?.currentWindowGlobal;
      if (!wg || !(wg.osPid > 0)) {
        continue;
      }
      const list = byPid.get(wg.osPid) ?? [];
      // A page still loading marks its id: growth starts counting once it's
      // loaded, not from the nearly empty page before.
      list.push({
        id: tab.hasAttribute("busy") ? `${wg.outerWindowId}*` : wg.outerWindowId,
        title: tab.label,
        active: (tab.selected && win.windowState !== win.STATE_MINIMIZED) || !!tab.soundPlaying,
      });
      byPid.set(wg.osPid, list);
    }
  }
  return byPid;
}

// ---- leaks: each minute's low point, and the trend through them ----

// Per minute: { t, procs: { pid: floor }, keys: { key: floor } }, where a
// floor is { key, tabs, min, active }: the lowest memory of the minute,
// which tabs were open (CHANGED if that changed within the minute) and
// whether one was in use.
let minutes = [];
const CHANGED = "~";
// key or "pid:<pid>" → trend, for the newest closed minute.
const trends = new Map();

function mergeFloors(into, now) {
  for (const [id, x] of Object.entries(now)) {
    const had = into[id];
    if (!had) {
      into[id] = { key: x.key, tabs: x.tabs, min: x.memory, active: x.active };
      continue;
    }
    had.min = Math.min(had.min, x.memory);
    had.active ||= x.active;
    if (had.tabs !== x.tabs || had.key !== x.key) {
      had.tabs = CHANGED;
    }
  }
}

// Adds a sample to its minute; true when it starts a new one (the one
// before is complete).
function recordMinute(t, procs, keys) {
  const m = Math.floor(t / MINUTE) * MINUTE;
  let cur = minutes.at(-1);
  const closed = !!cur && cur.t !== m;
  if (!cur || cur.t !== m) {
    cur = { t: m, procs: {}, keys: {} };
    minutes.push(cur);
    while (minutes[0].t < m - FLOORS_MS) {
      minutes.shift();
    }
    trends.clear();
  }
  mergeFloors(cur.procs, procs);
  mergeFloors(cur.keys, keys);
  return closed;
}

const median = arr => {
  const a = Float64Array.from(arr).sort();
  const mid = a.length >> 1;
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
};

// The trend of the low points over the newest stretch of complete minutes
// where pick(minute) had the same tabs (none loading, none opened or
// closed), going back up to FLOORS_MS; null if that's shorter than
// TREND_MIN_POINTS minutes. Theil–Sen (the median of every pair's slope),
// so jumps barely move it.
// → { from, to, delta, ms, perHour, tau, steady, inUse, leak }
export function floorTrend(pick, list = minutes) {
  const closed = list.slice(0, -1);
  const last = closed.length && pick(closed.at(-1));
  if (!last || last.tabs === CHANGED) {
    return null;
  }
  const stretch = [];
  for (let i = closed.length - 1; i >= 0; i--) {
    const x = pick(closed[i]);
    // A gap (Performance was off, or Firefox asleep) ends it too.
    if (!x || x.tabs !== last.tabs || x.key !== last.key || (stretch.length && stretch.at(-1).t - closed[i].t > 3 * MINUTE)) {
      break;
    }
    stretch.push({ t: closed[i].t, v: x.min, active: x.active });
  }
  let n = stretch.length;
  if (n < TREND_MIN_POINTS) {
    return null;
  }
  stretch.reverse();
  // Clean-ups don't come every minute: a minute's floor is the lowest of
  // the minutes around it (±ENVELOPE), so a page cleaned up every few
  // minutes has a smooth floor too.
  const raw = stretch.map(x => x.v);
  for (let i = 0; i < n; i++) {
    stretch[i].v = Math.min(...raw.slice(Math.max(0, i - ENVELOPE), i + ENVELOPE + 1));
  }
  // Pairs grow with the square: a long stretch is thinned to TREND_POINTS
  // evenly spaced minutes (smoothed already, so little is lost).
  if (n > TREND_POINTS) {
    const kept = Array.from({ length: TREND_POINTS }, (_, i) => stretch[Math.round((i * (n - 1)) / (TREND_POINTS - 1))]);
    stretch.length = 0;
    stretch.push(...kept);
    n = TREND_POINTS;
  }
  // Theil–Sen over points [a, b): the median of every pair's slope, in
  // bytes per ms; and Kendall's score (rising pairs minus falling ones).
  const fit = (a, b) => {
    const m = b - a;
    const slopes = new Float64Array((m * (m - 1)) / 2);
    let k = 0;
    let score = 0;
    for (let i = a; i < b; i++) {
      for (let j = i + 1; j < b; j++) {
        const d = stretch[j].v - stretch[i].v;
        slopes[k++] = d / (stretch[j].t - stretch[i].t);
        score += Math.sign(d);
      }
    }
    return { slope: median(slopes), tau: score / slopes.length };
  };
  const { slope, tau } = fit(0, n);
  // A leak climbs all along; a jump that stays rises in one half only.
  const half = n >> 1;
  const steady = Math.min(fit(0, half).slope, fit(half, n).slope) >= slope * LEAK_STEADY;
  const ms = stretch.at(-1).t - stretch[0].t;
  const from = median(stretch.slice(0, 3).map(x => x.v));
  const delta = slope * ms;
  const trend = {
    from,
    to: from + delta,
    delta,
    ms,
    perHour: slope * 60 * MINUTE,
    tau,
    steady,
    inUse: stretch.filter(x => x.active).length * 2 >= n,
  };
  trend.leak = isLeak(trend);
  return trend;
}

export function isLeak(t) {
  const f = t.inUse ? IN_USE_FACTOR : 1;
  return t.steady && t.tau >= LEAK_TAU && t.perHour >= LEAK_PER_HOUR * f && t.delta >= LEAK_RISE * f && t.delta >= t.from * LEAK_SHARE;
}

function cachedTrend(id, pick) {
  if (!trends.has(id)) {
    trends.set(id, floorTrend(pick));
  }
  return trends.get(id);
}

const processTrend = (pid, key) => cachedTrend(`pid:${pid}`, x => (x.procs[pid]?.key === key ? x.procs[pid] : null));
// A site's (or Firefox's, GPU's...) trend, all its processes together.
const keyTrend = key => cachedTrend(key, x => x.keys[key] ?? null);

async function sample() {
  await (coresReady ??= countCores());
  let begun = hrNow();
  const pending = ChromeUtils.requestProcInfo();
  let cost = hrNow() - begun;
  const info = await pending;
  if (!running) {
    return;
  }
  begun = hrNow();
  const t = Date.now();
  const raw = [
    { pid: info.pid, type: "browser", origin: "", memory: info.memory, cpuTime: info.cpuTime, windows: [] },
    ...info.children.map(c => ({
      pid: c.pid,
      type: c.type,
      origin: c.origin ?? "",
      memory: c.memory,
      cpuTime: c.cpuTime,
      windows: (c.windows ?? []).map(w => ({
        id: w.outerWindowId,
        url: w.documentURI?.spec ?? "",
        title: w.documentTitle ?? "",
        root: !!w.isProcessRoot,
      })),
    })),
  ];
  const seen = new Set();
  const processes = raw.map(p => {
    seen.add(p.pid);
    const prev = prevCpu.get(p.pid);
    // Percent of the whole CPU, like the Task Manager. A check right after
    // another (refresh()) keeps the last value: over a few milliseconds the
    // numbers swing wildly.
    let cpu = null;
    if (prev && t - prev.t < 1000) {
      cpu = prev.cpu;
    } else {
      if (prev) {
        cpu = Math.min(100, Math.max(0, (p.cpuTime - prev.ns) / ((t - prev.t) * 1e6) / cores) * 100);
      }
      prevCpu.set(p.pid, { ns: p.cpuTime, t, cpu });
    }
    return { ...p, cpu, private: /[\^&]privateBrowsingId=[1-9]/.test(p.origin), ...describeProcess(p) };
  });
  for (const pid of prevCpu.keys()) {
    if (!seen.has(pid)) {
      prevCpu.delete(pid);
    }
  }
  const keys = {};
  const cpu = {};
  let total = 0;
  let totalCpu = 0;
  const tabsOfPid = openTabs();
  // For leaks: each site process and each key with the tabs it had (growth
  // only counts while they stay the same, so opening more tabs isn't
  // "growing") and whether one is in use.
  const procs = {};
  const floors = {};
  for (const p of processes) {
    keys[p.key] = (keys[p.key] ?? 0) + p.memory;
    total += p.memory;
    if (p.cpu != null) {
      cpu[p.key] = (cpu[p.key] ?? 0) + p.cpu;
      totalCpu += p.cpu;
    }
    p.tabs = p.group === "sites" ? tabsOfPid.get(p.pid) ?? [] : [];
    const ids = p.tabs.map(x => x.id);
    const active = p.tabs.some(x => x.active);
    if (p.group === "sites") {
      procs[p.pid] = { key: p.key, memory: p.memory, tabs: ids.join(","), active };
    }
    const f = (floors[p.key] ??= { key: p.key, memory: 0, tabs: [], active: false });
    f.memory += p.memory;
    f.tabs.push(...ids.map(id => `${p.pid}:${id}`));
    f.active ||= active;
  }
  for (const f of Object.values(floors)) {
    f.tabs = f.tabs.sort().join(",");
  }
  latest = { t, total, cpu: Math.min(100, totalCpu), processes };
  history.push({ t, total, keys, cpu });
  const cutoff = t - HISTORY_MS;
  while (history.length && history[0].t < cutoff) {
    history.shift();
  }
  const minuteDone = recordMinute(t, procs, floors);
  try {
    checkAlerts(processes, minuteDone);
  } catch (e) {
    console.error("Firefox-Zen Performance: alerts", e);
  }
  cost += hrNow() - begun;
  costs.push(cost);
  if (costs.length > 20) {
    costs.shift();
  }
  notify(SAMPLE_TOPIC);
}

// ---- alerts ----

function checkAlerts(processes, minuteDone) {
  if (!Services.prefs.getBoolPref(PREFS.alerts, DEFAULTS.alerts) || history.length < 2) {
    return;
  }
  // A site counts as private when every process of it is.
  const sites = new Map();
  for (const p of processes) {
    if (p.group !== "sites" || !p.site) {
      continue;
    }
    const e = sites.get(p.key) ?? { label: p.label, memory: 0, private: true };
    e.memory += p.memory;
    e.private &&= p.private;
    sites.set(p.key, e);
  }
  dropGoneAlerts(sites, processes);
  for (const [key, e] of sites) {
    if (e.private) {
      continue;
    }
    // Once when it gets that big; again only if it grows a lot more, or
    // after it went back under.
    const big = alerted.get(`${key}:big`);
    const text = {
      title: `${e.label} is using ${fmt(e.memory)}`,
      body: "Much more than most sites. Unloading or reloading its tabs frees it; Performance shows which tabs.",
    };
    if (e.memory < ALERT_BIG) {
      alerted.delete(`${key}:big`);
      dropAlert(`${key}:big`);
    } else if (!big || e.memory >= big.memory + ALERT_BIG_AGAIN) {
      postAlert(`${key}:big`, e.memory, text);
    } else {
      updateAlert(`${key}:big`, text);
    }
  }
  // Leaking: each process on its own (one tab, often), once a minute,
  // from its low points while the same tabs were open the whole time.
  if (!minuteDone) {
    return;
  }
  for (const p of processes) {
    if (p.group !== "sites" || !p.site || p.private) {
      continue;
    }
    const g = processTrend(p.pid, p.key);
    if (!g?.leak) {
      continue;
    }
    const mins = Math.round(g.ms / MINUTE);
    const tabs = p.tabs ?? [];
    const what =
      tabs.length === 1
        ? { title: `${tabs[0].title || p.label} keeps growing`, who: `This ${p.label} tab` }
        : tabs.length
          ? { title: `${p.label} keeps growing`, who: `Its ${tabs.length} tabs` }
          : { title: `${p.label} keeps growing`, who: "It" };
    postAlert(`${p.key}:growing:${p.pid}`, p.memory, {
      title: what.title,
      body:
        `${what.who} kept climbing for ${mins} minutes${g.inUse ? "" : " in the background"}, by ${fmt(g.delta)} ` +
        `(about ${fmt(g.perHour)} an hour), and doesn't come back down. That's usually a memory leak; reloading it starts it fresh.`,
    });
  }
}

function postAlert(id, memory, { title, body }) {
  const last = alerted.get(id);
  if (last && Date.now() - last.t < ALERT_AGAIN_MS) {
    updateAlert(id, { title, body });
    return;
  }
  alerted.set(id, { t: Date.now(), memory });
  lazy.FzNotifications.add(
    { id: ALERT_PREFIX + id, kind: "performance", level: "warning", title, body, action: { view: "performance" } },
    { renotify: true, ttl: ALERT_TTL_MS }
  );
}

// New numbers for an alert still showing; it stays as new or seen as it
// was, and still goes when its time is up.
function updateAlert(id, { title, body }) {
  const n = lazy.FzNotifications.get(ALERT_PREFIX + id);
  if (n && (n.title !== title || n.body !== body)) {
    lazy.FzNotifications.add({ ...n, title, body });
  }
}

function dropAlert(id) {
  lazy.FzNotifications.remove(ALERT_PREFIX + id);
}

// Alerts about a site that's closed, or a process that's gone.
// Ids: "performance:<key>:big", "performance:<key>:growing:<pid>".
function dropGoneAlerts(sites, processes) {
  const pids = new Set(processes.map(p => p.pid));
  lazy.FzNotifications.clear(n => {
    if (n.kind !== "performance" || !n.id.startsWith(ALERT_PREFIX)) {
      return false;
    }
    const m = /^(.*):(big|growing:(\d+))$/.exec(n.id.slice(ALERT_PREFIX.length));
    return !m || !sites.has(m[1]) || (m[3] != null && !pids.has(Number(m[3])));
  });
}

// Every Performance alert, when they can't be kept up to date: alerts or
// Performance turned off, or from before this start.
function dropAllAlerts() {
  // At startup the saved notifications are read a moment later.
  lazy.FzNotifications.ready.then(() => lazy.FzNotifications.clear(n => n.kind === "performance"));
}

let sampling = false;

function tick() {
  timer = null;
  if (!running || sampling) {
    return;
  }
  sampling = true;
  sample()
    .catch(e => console.error("Firefox-Zen Performance:", e))
    .finally(() => {
      sampling = false;
      if (running && !timer) {
        slowTimer = isAway();
        timer = setTimeout(tick, nextDelay());
      }
    });
}

function start() {
  if (running) {
    return;
  }
  running = true;
  dropAllAlerts();
  try {
    idleService()?.addIdleObserver(idleObserver, IDLE_SECONDS);
  } catch (e) {
    console.error("Firefox-Zen Performance: idle observer", e);
  }
  tick();
}

function stop() {
  if (running) {
    try {
      idleService()?.removeIdleObserver(idleObserver, IDLE_SECONDS);
    } catch {}
  }
  running = false;
  away = false;
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  history = [];
  minutes = [];
  trends.clear();
  latest = null;
  lastScan = null;
  prevScan = null;
  lastScripts = null;
  lastFree = null;
  lastRecording = null;
  costs.length = 0;
  alerted.clear();
  dropAllAlerts();
  prevCpu.clear();
  notify(SAMPLE_TOPIC);
}

// A new interval applies right away.
function restart() {
  if (!running) {
    return;
  }
  if (timer) {
    clearTimeout(timer);
  }
  slowTimer = isAway();
  timer = setTimeout(tick, nextDelay());
}

// The branch also holds the alerts switch and the view's own prefs
// (.view.*): only on/off and the interval matter here.
const prefObserver = {
  observe(_subject, _topic, pref) {
    if (pref === PREFS.interval) {
      restart();
    } else if (pref === PREFS.alerts) {
      if (!Services.prefs.getBoolPref(PREFS.alerts, DEFAULTS.alerts)) {
        alerted.clear();
        dropAllAlerts();
      }
    } else if (pref === PREFS.enabled) {
      if (enabled()) {
        start();
      } else {
        stop();
      }
    }
  },
};
Services.prefs.addObserver(BRANCH, prefObserver);

// Loaded at startup: the first sample waits for the first window to finish
// starting, so it measures a running Firefox and adds nothing to startup.
if (enabled() && Services.wm.getMostRecentWindow("navigator:browser")?.gBrowserInit?.delayedStartupFinished) {
  start();
} else if (enabled()) {
  const startupObserver = {
    observe() {
      Services.obs.removeObserver(startupObserver, "browser-delayed-startup-finished");
      if (enabled()) {
        start();
      }
    },
  };
  Services.obs.addObserver(startupObserver, "browser-delayed-startup-finished");
}

// ---- scan: the memory reports ----

// "web (pid 7008)" → 7008; the main process reports with "".
function pidOf(processString, mainPid) {
  if (!processString) {
    return mainPid;
  }
  const m = /\(pid (\d+)/.exec(processString);
  return m ? Number(m[1]) : null;
}

// Report paths write "/" inside names as "\".
const unescape = s => s.replace(/\\/g, "/");

// What a page's memory is spent on, in plain words, in the order shown.
export const PAGE_PARTS = [
  { id: "scripts", label: "Scripts", hint: "The page's JavaScript and the data it keeps" },
  { id: "content", label: "Page content", hint: "The page's elements and text (DOM)" },
  { id: "layout", label: "Styles & layout", hint: "CSS and the layout of the page" },
  { id: "images", label: "Images", hint: "Decoded pictures" },
  { id: "media", label: "Video & audio", hint: "Media buffers" },
  { id: "extensions", label: "Extensions", hint: "Extensions' scripts running inside the page" },
  { id: "other", label: "Firefox's engine", hint: "What every site's process needs to run, usually 20 to 40 MB, plus memory not broken down further" },
];

// Each part's details: what a report path is, in plain words.
// [id, label, hint]
const ITEM = {
  objects: ["Objects and data", "What the page's scripts create and keep: lists, caches, loaded data"],
  strings: ["Text", "Strings the scripts keep, like loaded data, messages and code text"],
  code: ["Compiled code", "The page's JavaScript, compiled and ready to run"],
  bookkeeping: ["Object bookkeeping", "How the engine keeps track of the page's objects"],
  garbage: ["Freed, not given back yet", "Memory the page let go of; Firefox reuses it or gives it back soon"],
  "other-js": ["Other script memory", ""],
  elements: ["Elements", "The page's building blocks: boxes, buttons, lists, videos"],
  text: ["Text", "The words on the page"],
  orphans: ["Removed elements still kept", "Elements taken off the page that its scripts still hold on to. A lot of these usually means a leak; reloading frees them."],
  listeners: ["Event listeners", "What the page does on clicks, scrolls and keys"],
  "other-dom": ["Other page data", ""],
  sheets: ["Style sheets (CSS)", "The CSS files the page loaded"],
  rules: ["Style rules in use", "CSS rules matched to the page's elements"],
  computed: ["Computed styles", "The final look of each element"],
  boxes: ["Layout of elements", "Where each element sits on the page"],
  textruns: ["Text shaping", "Laid-out lines of text"],
  "other-layout": ["Other layout", ""],
  "media-resources": ["Downloaded video and audio", "Media fetched ahead, so playback doesn't stop"],
  "media-other": ["Other media", ""],
  workers: ["Background workers", "Scripts the page runs in the background (web workers)"],
  shared: ["Shared script data", "Code, text and new objects the process keeps for all its pages' scripts"],
  "engine-own": ["Firefox's own scripts", "Firefox's code that runs in every page process"],
  "engine-unknown": ["Not identified", "Memory Firefox's reports don't label"],
  "engine-threads": ["Threads", "The process's workers and their stacks"],
  "engine-gfx": ["Fonts and drawing", "Fonts and what's needed to draw the page"],
  "engine-network": ["Network", "Connections and the network cache"],
  "engine-styles": ["Shared styles", "Style data shared by the pages in the process"],
  "engine-other": ["Other internals", ""],
  cached: ["Pages kept for Back", "Pages you left, kept so Back is instant"],
};

const SCRIPT_KIND = {
  classes: "objects",
  strings: "strings",
  scripts: "code",
  "jit-scripts": "code",
  baseline: "code",
  ion: "code",
  "cacheir-stubs": "code",
  code: "code",
  "lazy-scripts": "code",
  "baseline-stubs": "code",
  "jit-zone": "code",
  scopes: "bookkeeping",
  "property-maps": "bookkeeping",
  shapes: "bookkeeping",
  "shape-tables": "bookkeeping",
  "propmap-tables": "bookkeeping",
  "getter-setters-gc-heap": "bookkeeping",
  "base-shapes": "bookkeeping",
  "unused-gc-things": "garbage",
  "gc-heap-arena-admin": "garbage",
};

const DOM_KIND = {
  "element-nodes": "elements",
  "text-nodes": "text",
  "cdata-nodes": "text",
  "comment-nodes": "other-dom",
  "orphan-nodes": "orphans",
  "event-targets": "listeners",
  "event-listeners": "listeners",
};

const LAYOUT_KIND = {
  "style-sheets": "sheets",
  "style-sets": "rules",
  "rule-processor": "rules",
  "style-structs": "computed",
  "computed-values": "computed",
  "pres-shell": "boxes",
  "pres-contexts": "boxes",
  frames: "boxes",
  "line-boxes": "boxes",
  "display-list": "boxes",
  "text-runs": "textruns",
};

// A report path inside a window: "active/window(url)/js-realm(...)/classes/...",
// "js-zone(0x..)/strings/...", "active/window(url)/dom/element-nodes"...
// Returns { part, item, frame } (frame: the window's address, or null).
function classifyWindowPath(rest) {
  let frame = null;
  let sub = rest;
  let cached = false;
  const win = /^(active|cached)\/window\((.*?)\)\/(.*)$/.exec(rest);
  if (win) {
    cached = win[1] === "cached";
    frame = unescape(win[2]);
    sub = win[3];
  }
  if (cached) {
    return { part: "other", item: "cached", frame };
  }
  let m = /^js-realm\(.*?\)\/([^/]+)/.exec(sub) ?? /^js-zone\([^)]*\)\/([^/]+)/.exec(sub);
  if (m) {
    return { part: "scripts", item: SCRIPT_KIND[m[1]] ?? "other-js", frame };
  }
  m = /^dom\/([^/]+)/.exec(sub);
  if (m) {
    return { part: "content", item: DOM_KIND[m[1]] ?? "other-dom", frame };
  }
  if (/^(property-tables|data-documents)/.test(sub)) {
    return { part: "content", item: "other-dom", frame };
  }
  m = /^layout\/([^/]+)/.exec(sub);
  if (m) {
    return { part: "layout", item: LAYOUT_KIND[m[1]] ?? "other-layout", frame };
  }
  return { part: "other", item: "engine-other", frame };
}

// A report path outside the windows, not an image, media or extension.
function engineItem(path) {
  if (path.startsWith("explicit/js-non-window/")) {
    return "engine-own";
  }
  if (path.startsWith("explicit/heap-unclassified")) {
    return "engine-unknown";
  }
  if (path.startsWith("explicit/threads/")) {
    return "engine-threads";
  }
  if (/^explicit\/(gfx|font|layout\/servo-ua)/.test(path)) {
    return "engine-gfx";
  }
  if (/^explicit\/(network|necko)/.test(path)) {
    return "engine-network";
  }
  if (path.startsWith("explicit/layout/")) {
    return "engine-styles";
  }
  return "engine-other";
}

const addTo = (obj, key, n) => (obj[key] = (obj[key] ?? 0) + n);

function hostOf(url) {
  if (/^(chrome|resource|moz-src):/.test(url)) {
    return "Firefox";
  }
  try {
    return Services.io.newURI(url).host || url;
  } catch {
    return url;
  }
}

// "https://i.ytimg.com/vi/x/hqdefault.jpg?sqp=…" → "hqdefault.jpg"
function nameOfUrl(url) {
  if (url.startsWith("data:")) {
    return "Embedded image";
  }
  try {
    const u = Services.io.newURI(url);
    const last = decodeURIComponent(u.filePath.split("/").filter(Boolean).pop() || "");
    return last || u.host || url;
  } catch {
    return url.slice(0, 60);
  }
}

function extensionOfHost(uuid) {
  try {
    const policy = WebExtensionPolicy.getByHostname(uuid);
    if (policy) {
      return { id: policy.id, name: policy.name };
    }
  } catch {}
  return { id: uuid, name: "Unknown extension" };
}

// Firefox's own add-ons (web compatibility fixes, picture-in-picture, ...).
function isBuiltIn(policy) {
  return policy.isPrivileged || /@(search\.)?mozilla\.org$/.test(policy.id);
}

const CONTENT_SCRIPT = /Content Script "(.*?)" \(ID: (.*?), /;
const EXPANDED_FIRST = /Expanded Principal \[([^,\]]+)/;

async function runScan() {
  const mgr = Cc["@mozilla.org/memory-reporter-manager;1"].getService(Ci.nsIMemoryReporterManager);
  const mainPid = Services.appinfo.processID;
  const chromeDir = unescape(PathUtils.join(PathUtils.profileDir, "chrome")).toLowerCase();
  const started = Date.now();

  // pid → { explicit, parts, windows: Map(id → { url, bytes, parts }) }
  const processes = new Map();
  // extension id → { id, name, background, pages: { site: bytes } }
  const extensions = new Map();
  const firefoxZen = { icons: 0, windows: new Map() };

  const proc = pid => {
    let p = processes.get(pid);
    if (!p) {
      // items: { part: { item: bytes } }, frames: { host: bytes },
      // images: { key: { name, size, host, used, bytes } }
      p = { explicit: 0, parts: {}, items: {}, frames: {}, images: {}, extensions: {}, windows: new Map() };
      processes.set(pid, p);
    }
    return p;
  };
  const ext = ({ id, name }) => {
    let e = extensions.get(id);
    if (!e) {
      e = { id, name, background: 0, pages: {} };
      extensions.set(id, e);
    }
    return e;
  };
  const addItem = (p, part, item, n) => addTo((p.items[part] ??= {}), item, n);

  const handle = (processString, path, kind, units, amount) => {
    if (units !== Ci.nsIMemoryReporter.UNITS_BYTES || !path.startsWith("explicit/") || amount <= 0) {
      return;
    }
    const pid = pidOf(processString, mainPid);
    if (pid == null) {
      return;
    }
    const p = proc(pid);
    p.explicit += amount;

    const top = /^explicit\/window-objects\/top\((.*), id=(\d+)\)\/(.*)$/.exec(path);
    if (top) {
      const url = unescape(top[1]);
      const id = Number(top[2]);
      const { part, item, frame } = classifyWindowPath(top[3]);
      let w = p.windows.get(id);
      if (!w) {
        w = { url, bytes: 0, parts: {} };
        p.windows.set(id, w);
      }
      w.bytes += amount;
      addTo(w.parts, part, amount);
      addTo(p.parts, part, amount);
      addItem(p, part, item, amount);
      if (frame && part !== "other") {
        addTo(p.frames, hostOf(frame), amount);
      }
      if (url.startsWith("moz-extension://")) {
        ext(extensionOfHost(url.slice(16).split("/")[0])).background += amount;
      }
      if (pid === mainPid && url.startsWith("chrome://browser/content/browser.xhtml") && part !== "scripts") {
        firefoxZen.windows.set(id, (firefoxZen.windows.get(id) ?? 0) + amount);
      }
      return;
    }

    // Workers: an extension's count as its own; a page's as its scripts.
    const worker = /^explicit\/workers\/workers\((.*?)\)\//.exec(path);
    if (worker && pid !== mainPid) {
      const uuid = /moz-extension:[\\/]+([0-9a-f-]{36})/.exec(path);
      if (uuid) {
        ext(extensionOfHost(uuid[1])).background += amount;
        addTo(p.parts, "other", amount);
        return;
      }
      addTo(p.parts, "scripts", amount);
      addItem(p, "scripts", "workers", amount);
      return;
    }

    if (path.startsWith("explicit/images/")) {
      addTo(p.parts, "images", amount);
      // content/, uncached/ (pictures not kept in the image cache)...
      const img = /^explicit\/images\/[^/]+\/[^/]+\/(used|unused)\/(?:progress=[^/]*\/)?image\((\d+x\d+), (.*?)\)(?:\/|$)/.exec(path);
      if (!img && path.includes("<non-notable images>")) {
        const e = (p.images.small ??= { name: "Small pictures", size: "", host: "Too small to list one by one", used: true, bytes: 0 });
        e.bytes += amount;
      }
      if (img) {
        const url = unescape(img[3]);
        const key = `${img[2]} ${url}`;
        const e = (p.images[key] ??= { name: nameOfUrl(url), size: img[2].replace("x", "×"), host: hostOf(url), used: img[1] === "used", bytes: 0 });
        e.bytes += amount;
      }
      if (pid === mainPid && unescape(path).toLowerCase().includes(chromeDir)) {
        firefoxZen.icons += amount;
      }
      return;
    }
    if (path.startsWith("explicit/media/") || path.startsWith("explicit/media-")) {
      addTo(p.parts, "media", amount);
      addItem(p, "media", /^explicit\/media\/resources/.test(path) ? "media-resources" : "media-other", amount);
      return;
    }

    const realm = /^explicit\/js-non-window\/zones\/zone\([^)]*\)\/realm\((.*)\)\//.exec(path);
    const cs = realm && CONTENT_SCRIPT.exec(realm[1]);
    if (cs) {
      const first = EXPANDED_FIRST.exec(realm[1]);
      const site = first ? siteOfOrigin(unescape(first[1])) : "";
      addTo(ext({ id: cs[2], name: cs[1] }).pages, site, amount);
      addTo(p.parts, "extensions", amount);
      addTo(p.extensions, cs[1], amount);
      return;
    }
    // Script data the process shares between its pages (compiled code,
    // script text, new objects): in a page's process, the pages' own.
    if (!realm && pid !== mainPid && path.startsWith("explicit/js-non-window/")) {
      addTo(p.parts, "scripts", amount);
      addItem(p, "scripts", "shared", amount);
      return;
    }
    addTo(p.parts, "other", amount);
    addItem(p, "other", engineItem(path), amount);
  };

  await new Promise((resolve, reject) => {
    try {
      mgr.getReports(handle, null, resolve, null, false);
    } catch (e) {
      reject(e);
    }
  });

  // Every running extension, also those with no memory of their own reported
  // (no background page). Firefox's built-in ones are marked: the view keeps
  // them apart from the ones you installed.
  for (const policy of WebExtensionPolicy.getActiveExtensions()) {
    ext({ id: policy.id, name: policy.name }).builtIn = isBuiltIn(policy);
  }
  for (const e of extensions.values()) {
    e.builtIn ??= false;
  }

  return {
    t: Date.now(),
    ms: Date.now() - started,
    processes,
    extensions,
    firefoxZen,
  };
}

// ---- Firefox-Zen's own scripts: a heap snapshot, read in a worker ----

async function runMeasureScripts() {
  const started = Date.now();
  // Synchronous: Firefox pauses while the snapshot is written.
  const path = ChromeUtils.saveHeapSnapshot({ runtime: true });
  const paused = Date.now() - started;
  const modsDir = PathUtils.toFileURI(PathUtils.join(PathUtils.profileDir, "chrome", "mods"));
  const worker = new ChromeWorker(WORKER_URL);
  try {
    const result = await new Promise((resolve, reject) => {
      worker.onmessage = e => (e.data?.error ? reject(new Error(e.data.error)) : resolve(e.data));
      worker.onerror = e => {
        e.preventDefault?.();
        reject(new Error(e.message || "The worker failed"));
      };
      worker.postMessage({ path, prefixes: [...SCRIPTS_PREFIXES, modsDir] });
    });
    return { ...result, t: Date.now(), paused, ms: Date.now() - started, modsPrefix: modsDir };
  } finally {
    worker.terminate();
    IOUtils.remove(path).catch(() => {});
  }
}

// ---- free memory: about:memory's "Minimize memory usage" ----

async function totalMemory() {
  const info = await ChromeUtils.requestProcInfo();
  return info.children.reduce((sum, c) => sum + c.memory, info.memory);
}

async function runFreeMemory() {
  const before = await totalMemory();
  // Every content process, then this one (GC, CC, dropped caches, given back).
  Services.obs.notifyObservers(null, "child-mmu-request");
  const mgr = Cc["@mozilla.org/memory-reporter-manager;1"].getService(Ci.nsIMemoryReporterManager);
  await new Promise(resolve => mgr.minimizeMemoryUsage(resolve));
  // The other processes finish on their own time.
  await new Promise(resolve => setTimeout(resolve, 3000));
  const after = await totalMemory();
  return { t: Date.now(), before, after, freed: Math.max(0, before - after) };
}

// ---- record: Firefox's profiler on a site's processes ----

// moz-extension UUID → the extension's name, to name its scripts.
function extensionNames() {
  const names = {};
  for (const policy of WebExtensionPolicy.getActiveExtensions()) {
    try {
      names[new URL(policy.getURL("")).host] = policy.name;
    } catch {}
  }
  return names;
}

async function runRecord({ key, label, pids, seconds }) {
  if (Services.profiler.IsActive()) {
    throw new Error("Firefox's profiler is already recording. Stop it first, then try again.");
  }
  const supported = Services.profiler.GetFeatures();
  Services.profiler.StartProfiler(
    RECORD_ENTRIES,
    RECORD_INTERVAL_MS,
    RECORD_FEATURES.filter(f => supported.includes(f)),
    pids.map(pid => `pid:${pid}`)
  );
  recording = { key, label, started: Date.now(), seconds };
  notify(SCAN_TOPIC);
  let profile;
  let additionalInformation;
  try {
    await new Promise(resolve => setTimeout(resolve, seconds * 1000));
    // No more samples while the other processes send theirs.
    Services.profiler.Pause();
    ({ profile, additionalInformation } = await Services.profiler.getProfileDataAsGzippedArrayBuffer());
  } finally {
    Services.profiler.StopProfiler();
  }
  const summary = await inWorker({ op: "profile", gz: profile.slice(0), pids, extensions: extensionNames() });
  return { t: Date.now(), key, label, seconds, summary, profile, additionalInformation };
}

function inWorker(message) {
  const worker = new ChromeWorker(WORKER_URL);
  return new Promise((resolve, reject) => {
    worker.onmessage = e => (e.data?.error ? reject(new Error(e.data.error)) : resolve(e.data));
    worker.onerror = e => {
      e.preventDefault?.();
      reject(new Error(e.message || "The worker failed"));
    };
    worker.postMessage(message, message.gz ? [message.gz] : []);
  }).finally(() => worker.terminate());
}

// The recording in the Firefox Profiler (profiler.firefox.com), the way the
// profiler's own toolbar button hands it over: the page gets it from this
// Firefox; nothing leaves the computer unless you upload it there.
async function openRecording() {
  const r = lastRecording;
  if (!r) {
    return;
  }
  const { require } = ChromeUtils.importESModule("resource://devtools/shared/loader/Loader.sys.mjs");
  const { openProfilerTab } = require("resource://devtools/client/performance-new/shared/browser.js");
  const background = ChromeUtils.importESModule("resource://devtools/client/performance-new/shared/background.sys.mjs");
  const { createLocalSymbolicationService } = ChromeUtils.importESModule(
    "resource://devtools/shared/performance-new/symbolication.sys.mjs"
  );
  const browser = await openProfilerTab({ profilerViewMode: undefined });
  background.registerProfileCaptureForBrowser(
    browser,
    { type: "SUCCESS", profile: r.profile },
    createLocalSymbolicationService(r.additionalInformation?.sharedLibraries ?? Services.profiler.sharedLibraries, []),
    r.additionalInformation?.jsSources ?? null
  );
  // In front, not behind the current tab.
  const win = browser.ownerGlobal;
  const tab = win?.gBrowser?.getTabForBrowser(browser);
  if (tab) {
    win.gBrowser.selectedTab = tab;
  }
}

// ---- API ----

export const FzPerformance = {
  PREFS,
  DEFAULTS,
  INTERVALS,
  GROUPS,
  PAGE_PARTS,
  ITEM,
  SAMPLE_TOPIC,
  SCAN_TOPIC,
  HISTORY_MS,
  // Leak trend of a key (a site, Firefox...), from its low points; null
  // until it has had the same tabs for a while. See floorTrend.
  trend: keyTrend,
  enabled,
  running: () => running,
  intervalMs,
  latest: () => latest,
  history: () => history,
  // Bytes of RAM in this computer.
  systemMemory() {
    try {
      return Services.sysinfo.getProperty("memsize");
    } catch {
      return 0;
    }
  },
  // A sample now (the Library just opened on Performance), not at the next tick.
  refresh() {
    if (!running || sampling) {
      return;
    }
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    tick();
  },

  lastScan: () => lastScan,
  previousScan: () => prevScan,
  scanning: () => !!scanning,
  scan() {
    scanning ??= runScan()
      .then(r => {
        if (running) {
          // Whose each process was, so the next scan only compares a
          // process with itself, not with a new one that got its ID.
          for (const [pid, p] of r.processes) {
            p.key = latest?.processes.find(x => x.pid === pid)?.key ?? null;
          }
          prevScan = lastScan;
          lastScan = r;
        }
        return r;
      })
      .finally(() => {
        scanning = null;
        notify(SCAN_TOPIC);
      });
    notify(SCAN_TOPIC);
    return scanning;
  },

  lastScripts: () => lastScripts,
  measuring: () => !!measuring,
  // What the checks cost: { ms: main-thread time per check, every: ms
  // between checks, away }.
  ownCost() {
    if (!costs.length) {
      return null;
    }
    return { ms: costs.reduce((a, b) => a + b, 0) / costs.length, every: nextDelay(), away: isAway() };
  },
  away: isAway,
  // A window came back (restored from minimized): back to the usual pace now.
  wake() {
    if (running && slowTimer && !isAway()) {
      FzPerformance.refresh();
    }
  },
  // Logical processors: CPU percentages are of all of them together.
  cores: () => cores,

  lastFree: () => lastFree,
  freeing: () => !!freeing,
  freeMemory() {
    freeing ??= runFreeMemory()
      .then(r => {
        if (running) {
          lastFree = r;
        }
        return r;
      })
      .finally(() => {
        freeing = null;
        notify(SCAN_TOPIC);
        FzPerformance.refresh();
      });
    notify(SCAN_TOPIC);
    return freeing;
  },

  // { key, label, started, seconds } while recording, else null.
  recording: () => recording,
  lastRecording: () => lastRecording,
  record({ key, label, pids, seconds = 10 }) {
    if (recording) {
      return Promise.reject(new Error("Already recording"));
    }
    return runRecord({ key, label, pids: [...pids], seconds })
      .then(r => {
        if (running) {
          lastRecording = r;
        }
        return r;
      })
      .finally(() => {
        recording = null;
        notify(SCAN_TOPIC);
      });
  },
  openRecording,
  // Drops the recording (and the profile it keeps in memory).
  clearRecording() {
    if (lastRecording) {
      lastRecording = null;
      notify(SCAN_TOPIC);
    }
  },

  measureScripts() {
    measuring ??= runMeasureScripts()
      .then(r => {
        if (running) {
          lastScripts = r;
        }
        return r;
      })
      .finally(() => {
        measuring = null;
        notify(SCAN_TOPIC);
      });
    notify(SCAN_TOPIC);
    return measuring;
  },

  describeProcess,
  siteOfOrigin,
};
