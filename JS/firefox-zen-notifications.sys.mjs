// ==UserScript==
// @name           Firefox-Zen Notifications
// @description    What the Library's Notifications board shows: updates, VirusTotal detections, ...
// ==/UserScript==

// Background module (shared by every window). Other modules add
// notifications here; JS/firefox-zen-notifications.uc.js shows them: the
// Library's Notifications board, a count on the footer's Library button and
// a bubble above it for the newest unread one.
//
// A notification:
//   { id, kind, level, title, body, time, read, action, private, expires }
// - id: stable, so the same event isn't added twice ("update:1.9.0",
//   "virustotal:<hash>:<path>"). Adding an id again updates its text and
//   keeps whether it was read.
// - kind: "update" | "virustotal" | ... (the board's icon).
// - level: "info" | "warning" | "danger".
// - action: what clicking it does, as data the window interprets:
//   { view: "about" } opens that Library view, { url } opens a tab.
// - private: kept in memory only (never written to disk), e.g. a private
//   space's download; its text names nothing from the space.
// - expires: when it goes away by itself (ms since 1970), or null. For news
//   that's soon out of date (Performance's "using a lot of memory"): add it
//   with { ttl }. Gone then from the board, the count and the bubbles, read
//   or not. Updating it (add() again with its id) keeps its time unless
//   renotify.
//
// Saved in chrome/.firefox-zen/notifications.json (the updater leaves that
// folder alone), at most MAX of them, newest first.

import { setTimeout, clearTimeout } from "resource://gre/modules/Timer.sys.mjs";

const STATE_DIR = PathUtils.join(PathUtils.profileDir, "chrome", ".firefox-zen");
const FILE = PathUtils.join(STATE_DIR, "notifications.json");
const TOPIC = "firefox-zen-notifications-changed";
const MAX = 100;
const LEVELS = ["info", "warning", "danger"];

// Settings → Notifications: the bubbles above the Library button (on by
// default), and how many of them show at once.
export const PREFS = {
  popups: "firefox-zen.notifications.popups",
  stack: "firefox-zen.notifications.stack",
};
export const DEFAULTS = { popups: true, stack: "3" };
export const STACKS = ["1", "3", "5"];

// What Send a sample sends, one after another.
const SAMPLES = [
  { level: "info", title: "This is a sample notification", body: "New notifications show here and on the Library's Notifications page." },
  { level: "warning", title: "A sample warning", body: "Warnings, like a site using a lot of memory, look like this." },
  { level: "danger", title: "A sample alert", body: "Serious ones, like a download flagged by VirusTotal, look like this." },
];
let sampleCount = 0;

const log = e => console.error("firefox-zen-notifications:", e);
const text = (v, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");

// id -> notification
let items = new Map();

function clean(n) {
  if (!n || typeof n.id !== "string" || !n.id || !text(n.title)) {
    return null;
  }
  const action = {};
  if (typeof n.action?.view === "string") {
    action.view = n.action.view;
  }
  if (typeof n.action?.url === "string" && /^https?:\/\//.test(n.action.url)) {
    action.url = n.action.url;
  }
  return {
    id: n.id.slice(0, 300),
    kind: text(n.kind, 40) || "info",
    level: LEVELS.includes(n.level) ? n.level : "info",
    title: text(n.title, 200),
    body: text(n.body),
    time: Number.isFinite(n.time) ? n.time : Date.now(),
    read: !!n.read,
    action: Object.keys(action).length ? action : null,
    private: !!n.private,
    expires: Number.isFinite(n.expires) ? n.expires : null,
  };
}

// The ones whose time is up go; the timer waits for the next one.
let expiryTimer = null;
function purgeExpired() {
  if (expiryTimer) {
    clearTimeout(expiryTimer);
    expiryTimer = null;
  }
  const now = Date.now();
  let any = false;
  let next = Infinity;
  for (const n of [...items.values()]) {
    if (n.expires == null) {
      continue;
    }
    if (n.expires <= now) {
      items.delete(n.id);
      any = true;
    } else {
      next = Math.min(next, n.expires);
    }
  }
  if (next < Infinity) {
    // At least a second apart; timers this long may fire a little early.
    expiryTimer = setTimeout(() => {
      if (purgeExpired()) {
        save();
        notify();
      }
    }, Math.max(1000, next - now + 50));
  }
  return any;
}

const sorted = () => [...items.values()].sort((a, b) => b.time - a.time);

const ready = (async () => {
  try {
    const data = await IOUtils.readJSON(FILE);
    for (const n of Array.isArray(data?.notifications) ? data.notifications : []) {
      const c = clean(n);
      if (c && !c.private) {
        items.set(c.id, c);
      }
    }
  } catch (e) {
    if (e.name !== "NotFoundError") {
      log(e);
    }
  }
  if (purgeExpired()) {
    save();
  }
  notify();
})();

let saveTimer = null;
let saving = Promise.resolve();
function save() {
  if (saveTimer) {
    return;
  }
  // Batches a burst of changes into one write.
  saveTimer = Promise.resolve().then(() => {
    saveTimer = null;
    const data = { version: 1, notifications: sorted().filter(n => !n.private) };
    saving = saving
      .then(async () => {
        await IOUtils.makeDirectory(STATE_DIR, { createAncestors: true });
        await IOUtils.writeJSON(FILE, data, { tmpPath: FILE + ".tmp" });
      })
      .catch(log);
  });
}

function notify() {
  Services.obs.notifyObservers(null, TOPIC);
}

function changed() {
  purgeExpired();
  // Oldest beyond MAX go.
  const all = sorted();
  for (const n of all.slice(MAX)) {
    items.delete(n.id);
  }
  save();
  notify();
}

export const FzNotifications = {
  TOPIC,
  PREFS,
  DEFAULTS,
  STACKS,
  ready,

  popups: () => Services.prefs.getBoolPref(PREFS.popups, DEFAULTS.popups),
  // How many bubbles show at once.
  stackSize() {
    const s = Services.prefs.getStringPref(PREFS.stack, DEFAULTS.stack);
    return Number(STACKS.includes(s) ? s : DEFAULTS.stack);
  },

  // A sample, to see how notifications look: info, warning and alert in
  // turn. In memory only, like a private one.
  sendSample() {
    const s = SAMPLES[sampleCount++ % SAMPLES.length];
    return this.add({ ...s, id: `sample:${Date.now()}:${sampleCount}`, kind: "sample", private: true });
  },

  // Newest first.
  list: () => sorted().map(n => ({ ...n })),
  get: id => (items.has(id) ? { ...items.get(id) } : null),
  unreadCount: () => [...items.values()].filter(n => !n.read).length,
  // The newest unread one, or null.
  latestUnread: () => sorted().find(n => !n.read) ?? null,

  // Adds it, or updates the one with its id (keeping `read`, its time and
  // when it expires unless `renotify`: then it's unread and newest again).
  // ttl: milliseconds until it goes away by itself (see expires).
  add(n, { renotify = false, ttl = null } = {}) {
    const time = n.time ?? Date.now();
    const c = clean({ ...n, time, expires: n.expires ?? (ttl > 0 ? time + ttl : null) });
    if (!c) {
      return null;
    }
    const old = items.get(c.id);
    if (old && !renotify) {
      c.read = old.read;
      c.time = old.time;
      c.expires = old.expires;
    }
    if (old && JSON.stringify(old) === JSON.stringify(c)) {
      return { ...old };
    }
    items.set(c.id, c);
    changed();
    return { ...c };
  },

  // id: one, or every one when left out.
  markRead(id) {
    let any = false;
    for (const n of id ? [items.get(id)].filter(Boolean) : items.values()) {
      if (!n.read) {
        n.read = true;
        any = true;
      }
    }
    if (any) {
      changed();
    }
  },

  remove(id) {
    if (items.delete(id)) {
      changed();
    }
  },

  // Removes those that fn(notification) returns true for; every one without fn.
  clear(fn = null) {
    let any = false;
    for (const n of [...items.values()]) {
      if (!fn || fn({ ...n })) {
        items.delete(n.id);
        any = true;
      }
    }
    if (any) {
      changed();
    }
  },
};
