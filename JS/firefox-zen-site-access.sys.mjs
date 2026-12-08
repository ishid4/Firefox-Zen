// ==UserScript==
// @name           Firefox-Zen Site Access
// @description    Edge-style site access for every extension: only when clicked, on chosen sites, or on all sites
// ==/UserScript==

// Background module (shared by every window). JS/firefox-zen-site-access.uc.js
// calls FzSiteAccess.init() and adds the menus, the Reload bar and the
// Add-ons Manager row.
//
// Self-contained so it can go once Firefox does this itself: turn
// Settings → Extension site access off (every extension runs as Firefox runs
// it again, right away), then delete
//   JS/firefox-zen-site-access.sys.mjs, .uc.js and .process.js
// and the "site-access" entry in JS/firefox-zen-settings.uc.js.
// Nothing is written to Firefox's own extension data: every change below is
// in memory and gone at the next start without this file. The choices live
// in one pref, SITES_PREF.
//
// Firefox 162 only gives extensions in the newer format (Manifest V3) site
// controls; older ones (Manifest V2, e.g. Grammarly) always run everywhere
// they asked for. For an extension set to "when clicked" or "on specific
// sites" (modes), while the switch is on:
// - Site permissions: its allowed origins are narrowed, in the parent and
//   every page process, to the sites it may use now (its chosen sites and
//   the ones you clicked it on), never more than it asked for. This is what
//   Firefox itself checks before an extension reads or changes a site, runs
//   tabs.executeScript, sees webRequest...
// - Page scripts: an older extension's manifest content scripts don't check
//   permissions. JS/firefox-zen-site-access.process.js, in every process,
//   swaps them for copies that do (as newer extensions' scripts already are).
// - Background requests: while it may run on no open tab it is offline:
//   every request its background starts (fetch, XHR, beacons, images,
//   frames, WebSockets) is cancelled. Its own popup, options page and tabs
//   still go online, so settings and sign-in work.
// A click on its toolbar button (or its Extensions panel entry) lets it run
// on that site until the site's last tab closes (allowClicked); not saved.
//
// Not covered: native messaging (talking to a program on the computer).

const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  ExtensionCommon: "resource://gre/modules/ExtensionCommon.sys.mjs",
  Management: "resource://gre/modules/Extension.sys.mjs",
});

const PREF = "firefox-zen.site-access";
// { [extension id]: { mode: "click" | "sites", sites: [host, ...] } };
// missing: "all", as Firefox runs it.
const SITES_PREF = "firefox-zen.site-access.extensions";
const PROCESS_SCRIPT = "chrome://userscripts/content/firefox-zen-site-access.process.js";
// The ids whose page scripts follow their permissions, for page processes
// started later (read by the process script).
const IDS_KEY = "FzSiteAccess:ids";
const SWAP_MESSAGE = "FzSiteAccess:Swap";

const log = e => console.error("firefox-zen-site-access:", e);
const on = () => Services.prefs.getBoolPref(PREF, false);

// Extensions this module narrowed: id -> { original: [pattern...],
// ext: Extension }. `original` is what Firefox gave it (kept in step with
// permissions granted or removed meanwhile, see watchPermissions).
const managed = new Map();
// id -> Set of hosts it was clicked on, while a tab of them is open.
const clicked = new Map();
// Hosts of every open tab (sweep()).
let openHosts = new Set();
const listeners = new Set();
let started = false;
let processScriptLoaded = false;

function readChoices() {
  try {
    const value = JSON.parse(Services.prefs.getStringPref(SITES_PREF, "{}"));
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch (e) {
    return {};
  }
}

function writeChoices(choices) {
  for (const [id, c] of Object.entries(choices)) {
    if (!c || c.mode === "all" || (c.mode !== "click" && c.mode !== "sites")) {
      delete choices[id];
    } else if (c.mode === "sites" && !c.sites?.length) {
      choices[id] = { mode: "click", sites: [] };
    }
  }
  if (Object.keys(choices).length) {
    Services.prefs.setStringPref(SITES_PREF, JSON.stringify(choices));
  } else {
    Services.prefs.clearUserPref(SITES_PREF);
  }
}

const choiceOf = id => {
  const c = readChoices()[id];
  return c?.mode === "click" || c?.mode === "sites"
    ? { mode: c.mode, sites: Array.isArray(c.sites) ? c.sites.filter(s => typeof s === "string") : [] }
    : { mode: "all", sites: [] };
};

const hostOf = uri => {
  try {
    return uri && (uri.scheme === "http" || uri.scheme === "https") ? uri.host : "";
  } catch (e) {
    return "";
  }
};

const patternFor = host => `*://${host}/*`;
const isSelf = pattern => pattern.startsWith("moz-extension:");

function notify() {
  for (const fn of listeners) {
    try {
      fn();
    } catch (e) {
      log(e);
    }
  }
}

// ---- permissions ----

// Sets the extension's allowed origins to `patterns` (plus its own
// moz-extension pages) in the parent and every page process, the way
// Firefox's own permission changes do, but without caching them to disk.
function setOrigins(ext, patterns) {
  const policy = ext.policy;
  const current = policy.allowedOrigins.patterns.map(p => p.pattern);
  const wanted = new Set(patterns);
  const remove = current.filter(p => !isSelf(p) && !wanted.has(p));
  const add = [...wanted].filter(p => !current.includes(p));
  for (const [list, isAdd] of [
    [remove, false],
    [add, true],
  ]) {
    if (!list.length) {
      continue;
    }
    lazy.ExtensionCommon.updateAllowedOrigins(policy, list, isAdd);
    ext.allowedOrigins = policy.allowedOrigins;
    if (policy.active) {
      ext.setSharedData("", ext.serialize());
      Services.ppmm.sharedData.flush();
      ext.broadcast("Extension:UpdatePermissions", { id: ext.id, origins: list, permissions: [], add: isAdd });
    }
  }
}

// Firefox adds or removes origins on the narrowed set when the extension
// asks for more (permissions.request) or gives some up: keep `original` in
// step, then narrow again.
const watched = new WeakSet();
function watchPermissions(ext) {
  if (watched.has(ext)) {
    return;
  }
  watched.add(ext);
  const follow = isAdd => (event, perms) => {
    const entry = managed.get(ext.id);
    if (!entry || entry.ext !== ext) {
      return;
    }
    const origins = perms?.origins ?? [];
    entry.original = isAdd
      ? [...new Set([...entry.original, ...origins])]
      : entry.original.filter(p => !origins.includes(p));
    apply(ext.id);
  };
  ext.on("add-permissions", follow(true));
  ext.on("remove-permissions", follow(false));
}

// The sites it may use now: its chosen ones and the ones it was clicked on,
// only where it asked for access.
function allowedHosts(id) {
  const choice = choiceOf(id);
  const hosts = new Set(choice.mode === "sites" ? choice.sites : []);
  for (const h of clicked.get(id) ?? []) {
    hosts.add(h);
  }
  return hosts;
}

function askedFor(entry, host) {
  const set = new MatchPatternSet(entry.original.filter(p => !isSelf(p)), { ignorePath: true });
  return ["https", "http"].some(s => set.matches(Services.io.newURI(`${s}://${host}/`)));
}

function swapScripts(id, value) {
  const ids = new Set(Services.ppmm.sharedData.get(IDS_KEY) ?? []);
  value ? ids.add(id) : ids.delete(id);
  Services.ppmm.sharedData.set(IDS_KEY, [...ids]);
  Services.ppmm.sharedData.flush();
  if (value && !processScriptLoaded) {
    processScriptLoaded = true;
    Services.ppmm.loadProcessScript(PROCESS_SCRIPT, true);
  }
  Services.ppmm.broadcastAsyncMessage(SWAP_MESSAGE, { id, on: value });
}

// An older extension's manifest content scripts, as page processes create
// them when it starts (its shared data): checking permissions or not.
// Marked before Firefox tells page processes it started (onStartup), they
// never run on open tabs where it isn't allowed, also on an update or
// reload; the process script swaps the ones already running.
function markScripts(entry, value) {
  const ext = entry.ext;
  if (ext.manifestVersion >= 3) {
    return;
  }
  let changed = false;
  for (const options of ext.contentScripts ?? []) {
    if (value && !options.checkPermissions) {
      options.checkPermissions = true;
      entry.marked.add(options);
      changed = true;
    } else if (!value && entry.marked.has(options)) {
      delete options.checkPermissions;
      changed = true;
    }
  }
  if (!value) {
    entry.marked.clear();
  }
  if (changed) {
    ext.setSharedData("", ext.serialize());
    Services.ppmm.sharedData.flush();
  }
}

// Brings the extension in line with its choice (or back to Firefox's).
function apply(id) {
  const policy = WebExtensionPolicy.getByID(id);
  const ext = policy?.extension;
  if (!ext || ext.type !== "extension") {
    return;
  }
  const choice = choiceOf(id);
  let entry = managed.get(id);
  if (!on() || choice.mode === "all") {
    if (entry) {
      restore(id);
    }
    return;
  }
  if (!entry || entry.ext !== ext) {
    // New, or started again (update, reload): Firefox gave it its full set.
    entry = { ext, original: policy.allowedOrigins.patterns.map(p => p.pattern), marked: new Set() };
    managed.set(id, entry);
    watchPermissions(ext);
    markScripts(entry, true);
    swapScripts(id, true);
  }
  const patterns = [...allowedHosts(id)].filter(h => askedFor(entry, h)).map(patternFor);
  setOrigins(ext, patterns);
}

function restore(id) {
  const entry = managed.get(id);
  managed.delete(id);
  if (!entry) {
    return;
  }
  try {
    if (WebExtensionPolicy.getByID(id)?.extension === entry.ext) {
      markScripts(entry, false);
      setOrigins(entry.ext, entry.original.filter(p => !isSelf(p)));
    }
  } catch (e) {
    log(e);
  }
  swapScripts(id, false);
}

function applyAll() {
  for (const policy of WebExtensionPolicy.getActiveExtensions()) {
    try {
      apply(policy.id);
    } catch (e) {
      log(e);
    }
  }
  for (const id of [...managed.keys()]) {
    if (!WebExtensionPolicy.getByID(id)) {
      managed.delete(id);
    }
  }
  if (!managed.size && processScriptLoaded) {
    Services.ppmm.removeDelayedProcessScript(PROCESS_SCRIPT);
    processScriptLoaded = false;
  }
  notify();
}

// ---- open tabs ----

// Every window's tabs: which hosts are open. Clicked sites whose last tab
// closed are forgotten.
function sweep() {
  const hosts = new Set();
  for (const win of Services.wm.getEnumerator("navigator:browser")) {
    for (const tab of win.gBrowser?.tabs ?? []) {
      const h = hostOf(tab.linkedBrowser?.currentURI);
      if (h) {
        hosts.add(h);
      }
    }
  }
  openHosts = hosts;
  for (const [id, set] of clicked) {
    let changed = false;
    for (const h of set) {
      if (!hosts.has(h)) {
        set.delete(h);
        changed = true;
      }
    }
    if (!set.size) {
      clicked.delete(id);
    }
    if (changed) {
      apply(id);
      notify();
    }
  }
}

// May the extension go online: it may run on some open tab.
function online(id) {
  for (const h of allowedHosts(id)) {
    if (openHosts.has(h)) {
      return true;
    }
  }
  return false;
}

// ---- background requests ----

// A request from one of the extension's visible pages (popup, options,
// sidebar, a tab), not its background.
function fromVisiblePage(channel, ext) {
  const bc = channel.loadInfo?.browsingContext?.top;
  if (!bc) {
    // Background service worker or a hidden window: background.
    return false;
  }
  const backgroundBrowser = ext.backgroundContext?.xulBrowser ?? ext.backgroundBrowser;
  if (backgroundBrowser && bc.embedderElement === backgroundBrowser) {
    return false;
  }
  const win = bc.embedderElement?.ownerGlobal;
  // Background pages live in a windowless hidden browser.
  return !!win && !win.document?.documentURI?.startsWith("chrome://extensions/content/dummy");
}

const requestObserver = {
  observe(subject) {
    if (!managed.size) {
      return;
    }
    try {
      const channel = subject.QueryInterface(Ci.nsIChannel);
      const info = channel.loadInfo;
      const id = info?.loadingPrincipal?.addonId || info?.triggeringPrincipal?.addonId;
      const entry = id && managed.get(id);
      if (!entry || online(id) || fromVisiblePage(channel, entry.ext)) {
        return;
      }
      channel.cancel(Cr.NS_ERROR_ABORT);
    } catch (e) {
      // Not a channel this applies to.
    }
  },
};

// ---- startup ----

const prefObserver = {
  observe(subject, topic, data) {
    if (data === PREF && !on()) {
      clicked.clear();
    }
    applyAll();
  },
};

// Management "startup" runs before Firefox tells page processes the
// extension started (runManifest broadcasts Extension:Startup right after):
// narrowed here, it never runs unrestricted on open tabs.
function onExtensionStartup(event, ext) {
  try {
    if (managed.get(ext.id)?.ext !== ext) {
      managed.delete(ext.id);
    }
    apply(ext.id);
  } catch (e) {
    log(e);
  }
}

function onExtensionReady(event, ext) {
  try {
    if (managed.get(ext.id)?.ext !== ext) {
      managed.delete(ext.id);
    }
    apply(ext.id);
    notify();
  } catch (e) {
    log(e);
  }
}

export const FzSiteAccess = {
  PREF,
  SITES_PREF,

  init() {
    if (started) {
      return;
    }
    started = true;
    // Also SITES_PREF: it starts with PREF.
    Services.prefs.addObserver(PREF, prefObserver);
    Services.obs.addObserver(requestObserver, "http-on-opening-request");
    lazy.Management.on("startup", onExtensionStartup);
    lazy.Management.on("ready", onExtensionReady);
    sweep();
    applyAll();
  },

  enabled: on,

  // fn() whenever a choice, a click or an extension changes.
  addListener(fn) {
    listeners.add(fn);
  },
  removeListener(fn) {
    listeners.delete(fn);
  },

  // Tabs opened, closed or moved to another site (called by every window).
  tabsChanged: sweep,

  hostOf,

  // "click" | "sites" | "all", and the chosen sites.
  choice: choiceOf,

  // Whether the extension asked for access to `host` (or any site, without
  // one): only those can be limited or allowed.
  canRunOn(id, host = "") {
    const policy = WebExtensionPolicy.getByID(id);
    if (!policy || policy.extension?.type !== "extension") {
      return false;
    }
    const entry = managed.get(id) ?? { original: policy.allowedOrigins.patterns.map(p => p.pattern) };
    if (!host) {
      return entry.original.some(p => !isSelf(p)) || policy.contentScripts.length > 0;
    }
    return askedFor(entry, host);
  },

  // May it run on `host` right now (chosen, clicked, or all sites).
  allowedOn(id, host) {
    return choiceOf(id).mode === "all" || allowedHosts(id).has(host);
  },
  clickedOn: (id, host) => !!clicked.get(id)?.has(host),

  // Menu and Add-ons Manager choices.
  setMode(id, mode) {
    const choices = readChoices();
    const sites = choices[id]?.sites ?? [];
    choices[id] = { mode, sites: mode === "sites" ? sites : [] };
    writeChoices(choices);
  },
  // "Allowed on <host>": specific sites, this one added.
  allowSite(id, host) {
    const choices = readChoices();
    const sites = new Set(choices[id]?.mode === "sites" ? choices[id].sites : []);
    sites.add(host);
    choices[id] = { mode: "sites", sites: [...sites] };
    writeChoices(choices);
  },
  removeSite(id, host) {
    const choices = readChoices();
    const c = choices[id];
    if (c?.mode !== "sites") {
      return;
    }
    c.sites = c.sites.filter(s => s !== host);
    writeChoices(choices);
  },
  // "Allow only when clicked" from a site's menu: that site comes off the
  // list; with none left, when clicked everywhere.
  onlyWhenClicked(id, host) {
    const c = choiceOf(id);
    if (c.mode === "sites" && host && c.sites.includes(host) && c.sites.length > 1) {
      FzSiteAccess.removeSite(id, host);
    } else {
      FzSiteAccess.setMode(id, "click");
    }
  },

  // Its button was clicked on a page of `host`: it may run there until the
  // site's last tab closes. True when that changed anything.
  allowClicked(id, host) {
    if (!on() || !host || FzSiteAccess.allowedOn(id, host) || !FzSiteAccess.canRunOn(id, host)) {
      return false;
    }
    let set = clicked.get(id);
    if (!set) {
      clicked.set(id, (set = new Set()));
    }
    set.add(host);
    openHosts.add(host);
    apply(id);
    notify();
    return true;
  },
};
