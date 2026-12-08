// ==UserScript==
// @name           Firefox-Zen Site Access (window)
// @description    Site Access in extensions' right-click menus, the Reload bar, and a Site access row in the Add-ons Manager
// @include        main
// ==/UserScript==

// The window side of JS/firefox-zen-site-access.sys.mjs (how it works and
// how to remove it: see there).
// - Right-click an extension's toolbar button or its Extensions panel entry:
//   Site access → Allow only when clicked / Allowed on <site> / Allowed on
//   all sites, like Edge. Firefox's own site items (newer extensions only)
//   are hidden while this is on.
// - Clicking an extension's button lets a "when clicked" one run on that
//   site.
// - After a change that only takes effect on reload, a Reload bar.
// - about:addons, an extension's details: a Site access row (When you click
//   the extension / On specific sites / On all sites) with its sites.

(function () {
  "use strict";

  const { FzSiteAccess: SA } = ChromeUtils.importESModule(
    "chrome://userscripts/content/firefox-zen-site-access.sys.mjs"
  );
  if (!window.gBrowser) {
    return;
  }
  SA.init();

  const ROOT_ATTR = "fz-site-access";
  const ITEM_CLASS = "fz-site-access-item";
  const BAR_ID = "fz-site-access-reload";
  const MENUS = ["toolbar-context-menu", "unified-extensions-context-menu"];
  const MODES = [
    ["click", "When you click the extension"],
    ["sites", "On specific sites"],
    ["all", "On all sites"],
  ];

  const log = e => console.error("firefox-zen-site-access:", e);
  const nameOf = id => WebExtensionPolicy.getByID(id)?.name || "The extension";
  const currentHost = () => SA.hostOf(gBrowser.selectedBrowser.currentURI);

  // Its page scripts would run on this page (so a reload changes something).
  function scriptsMatch(id, uri) {
    try {
      return !!WebExtensionPolicy.getByID(id)?.contentScripts.some(cs => cs.matches.matches(uri));
    } catch (e) {
      return false;
    }
  }

  // ---- styles (menus here, Firefox's own site items hidden) ----

  const CSS = `
    :root[${ROOT_ATTR}] menuitem[data-l10n-id^="origin-controls-"],
    :root[${ROOT_ATTR}] menuitem[data-l10n-id^="origin-controls-"] + menuseparator { display: none !important; }
    menuitem.fz-site-access-header { font-weight: 600; opacity: 1 !important; color: inherit !important; }
  `;
  window.windowUtils.loadSheetUsingURIString(
    `data:text/css;charset=utf-8,${encodeURIComponent(CSS)}`,
    window.windowUtils.AUTHOR_SHEET
  );
  const syncRoot = () => document.documentElement.toggleAttribute(ROOT_ATTR, SA.enabled());

  // ---- Reload bar ----

  function showReload(browser, text) {
    const box = gBrowser.getNotificationBox(browser);
    box.getNotificationWithValue(BAR_ID)?.close();
    box
      .appendNotification(
        BAR_ID,
        { label: text, priority: box.PRIORITY_INFO_MEDIUM },
        [
          {
            label: "Reload",
            accessKey: "R",
            callback: () => {
              browser.reload();
            },
          },
        ]
      )
      .catch(log);
  }

  // Runs `change`, then offers a reload if the extension's page scripts
  // would start or stop on the selected page because of it.
  function withReload(id, change) {
    const browser = gBrowser.selectedBrowser;
    const uri = browser.currentURI;
    const host = SA.hostOf(uri);
    const before = host && SA.allowedOn(id, host);
    change();
    const after = host && SA.allowedOn(id, host);
    if (host && before !== after && scriptsMatch(id, uri)) {
      showReload(
        browser,
        after ? `Reload to let ${nameOf(id)} run on this page.` : `Reload to stop ${nameOf(id)} on this page.`
      );
    }
  }

  // ---- clicking an extension's button ----

  let lastClick = { id: "", at: 0 };
  function onButton(e) {
    if (!SA.enabled() || (e.type === "mousedown" && e.button !== 0)) {
      return;
    }
    const button = e.target.closest?.(".unified-extensions-item-action-button[data-extensionid]");
    const id = button?.dataset.extensionid;
    if (!id || button.disabled) {
      return;
    }
    // Toolbar buttons act on mousedown, panel entries on command: once.
    if (lastClick.id === id && Date.now() - lastClick.at < 800) {
      return;
    }
    lastClick = { id, at: Date.now() };
    const browser = gBrowser.selectedBrowser;
    const host = SA.hostOf(browser.currentURI);
    if (SA.allowClicked(id, host) && scriptsMatch(id, browser.currentURI)) {
      showReload(browser, `Reload to let ${nameOf(id)} run on this page.`);
    }
  }
  window.addEventListener("mousedown", onButton, true);
  window.addEventListener("command", onButton, true);

  // ---- right-click menus ----

  function menuItems(popup, id) {
    const host = currentHost();
    const choice = SA.choice(id);
    const item = (label, attrs = {}) => {
      const mi = document.createXULElement("menuitem");
      mi.classList.add(ITEM_CLASS);
      mi.setAttribute("label", label);
      for (const [k, v] of Object.entries(attrs)) {
        if (v === true) {
          mi.setAttribute(k, "true");
        } else if (v) {
          mi.setAttribute(k, v);
        }
      }
      return mi;
    };
    const runsHere = host ? SA.canRunOn(id, host) : false;
    const onSite = choice.mode === "sites" && choice.sites.includes(host);
    const header = item("Site access", { disabled: true, id: "fz-site-access-header" });
    header.classList.add("fz-site-access-header");
    const whenClicked = item("Allow only when clicked", {
      id: "fz-site-access-click",
      type: "radio",
      name: "fz-site-access",
      checked: choice.mode === "click" || (choice.mode === "sites" && !onSite),
      disabled: !runsHere,
    });
    const thisSite = item(host ? `Allowed on ${host}` : "Allowed on this site", {
      id: "fz-site-access-site",
      type: "radio",
      name: "fz-site-access",
      checked: onSite,
      disabled: !runsHere,
    });
    const allSites = item("Allowed on all sites", {
      id: "fz-site-access-all",
      type: "radio",
      name: "fz-site-access",
      checked: choice.mode === "all",
      disabled: !runsHere,
    });
    whenClicked.addEventListener("command", () => withReload(id, () => SA.onlyWhenClicked(id, host)));
    thisSite.addEventListener("command", () => withReload(id, () => SA.allowSite(id, host)));
    allSites.addEventListener("command", () => withReload(id, () => SA.setMode(id, "all")));
    const sep = document.createXULElement("menuseparator");
    sep.classList.add(ITEM_CLASS);
    return [header, whenClicked, thisSite, allSites, sep];
  }

  function onMenuShowing(e) {
    const popup = e.target;
    if (!MENUS.includes(popup.id)) {
      return;
    }
    popup.querySelectorAll(`:scope > .${ITEM_CLASS}`).forEach(n => n.remove());
    if (!SA.enabled()) {
      return;
    }
    const id = popup.triggerNode?.closest?.("[data-extensionid]")?.dataset.extensionid;
    if (!id || !SA.canRunOn(id)) {
      return;
    }
    // Where Firefox puts its own site items: before Pin to Toolbar /
    // Manage Extension, after the extension's own items.
    const before =
      popup.querySelector(":scope > .customize-context-manageExtension") ||
      popup.querySelector(":scope > .unified-extensions-context-menu-pin-to-toolbar");
    for (const node of menuItems(popup, id)) {
      popup.insertBefore(node, before);
    }
  }
  for (const id of MENUS) {
    document.getElementById(id)?.addEventListener("popupshowing", onMenuShowing);
  }

  // ---- open tabs (when-clicked sites last until their last tab closes) ----

  let sweepTimer = 0;
  const tabsChanged = () => {
    clearTimeout(sweepTimer);
    sweepTimer = setTimeout(() => SA.tabsChanged(), 300);
  };
  gBrowser.tabContainer.addEventListener("TabClose", tabsChanged);
  gBrowser.addTabsProgressListener({
    onLocationChange(browser, webProgress, request, location) {
      if (!webProgress.isTopLevel) {
        return;
      }
      tabsChanged();
      if (location.spec.startsWith("about:addons")) {
        watchAddons(browser);
      }
    },
  });
  window.addEventListener("unload", () => SA.removeListener(onChange));

  // ---- about:addons: a Site access row in an extension's details ----

  const ADDONS_CSS = `
    .fz-site-access-row select { min-width: 14em; }
    .fz-site-access-sites { display: flex; flex-direction: column; gap: 4px; margin-top: 8px; }
    .fz-site-access-site { display: flex; align-items: center; gap: 8px; }
    .fz-site-access-site span { flex: 1; }
    .fz-site-access-add { display: flex; gap: 8px; margin-top: 4px; }
    .fz-site-access-add input { flex: 1; }
  `;
  const docs = new Set();
  // about:addons document -> the extension whose empty site list is open
  // ("On specific sites" picked, no site added yet).
  const openList = new WeakMap();

  function watchAddons(browser) {
    const doc = browser.contentDocument;
    if (!doc || docs.has(doc)) {
      return;
    }
    const start = () => {
      if (docs.has(doc)) {
        return;
      }
      docs.add(doc);
      const style = doc.createElement("style");
      style.textContent = ADDONS_CSS;
      doc.head.append(style);
      new doc.defaultView.MutationObserver(() => renderAddons(doc)).observe(doc.body, {
        childList: true,
        subtree: true,
      });
      doc.defaultView.addEventListener("unload", () => docs.delete(doc), { once: true });
      renderAddons(doc);
    };
    if (doc.readyState === "complete") {
      start();
    } else {
      doc.defaultView.addEventListener("load", start, { once: true });
    }
  }

  // A host from what was typed: "steam.design", "https://steam.design/x".
  function parseHost(text) {
    const t = text.trim();
    if (!t) {
      return "";
    }
    try {
      return SA.hostOf(Services.io.newURI(/^https?:\/\//i.test(t) ? t : `https://${t}`));
    } catch (e) {
      return "";
    }
  }

  function siteAccessRow(doc, id) {
    const el = (tag, attrs = {}, ...children) => {
      const n = doc.createElement(tag);
      for (const [k, v] of Object.entries(attrs)) {
        if (k === "text") {
          n.textContent = v;
        } else if (typeof v === "function") {
          n.addEventListener(k, v);
        } else if (v != null && v !== false) {
          n.setAttribute(k, v === true ? "" : v);
        }
      }
      n.append(...children.filter(Boolean));
      return n;
    };
    const choice = SA.choice(id);
    const select = el(
      "select",
      { "aria-label": "Site access" },
      ...MODES.map(([value, label]) => el("option", { value, text: label, selected: choice.mode === value }))
    );
    select.addEventListener("change", () => {
      if (select.value === "sites" && !choice.sites.length) {
        // No site yet: the list opens to add one; until then, when clicked.
        openList.set(doc, id);
        SA.setMode(id, "click");
        renderAddons(doc);
        return;
      }
      openList.delete(doc);
      SA.setMode(id, select.value);
    });
    const row = el(
      "div",
      { class: "addon-detail-row fz-site-access-row", "data-fz-id": id },
      el("label", { text: "Site access" }),
      select
    );
    const help = el(
      "div",
      { class: "addon-detail-row addon-detail-help-row fz-site-access-help", "data-fz-id": id },
      "Allow this extension to read and change your data on websites you visit. When it isn't allowed on any open tab, it can't go online either."
    );
    return { row, help, select, el, choice };
  }

  function renderSites(doc, id, help, el, choice, open) {
    if (choice.mode !== "sites" && open !== id) {
      return;
    }
    if (open === id) {
      help.parentNode.querySelector(".fz-site-access-row select").value = "sites";
    }
    const list = el("div", { class: "fz-site-access-sites" });
    for (const host of choice.mode === "sites" ? choice.sites : []) {
      list.append(
        el(
          "div",
          { class: "fz-site-access-site" },
          el("span", { text: host }),
          el("button", { type: "button", text: "Remove", click: () => SA.removeSite(id, host) })
        )
      );
    }
    const input = el("input", { type: "text", placeholder: "Add a site, like steam.design" });
    const add = () => {
      const host = parseHost(input.value);
      if (!host) {
        input.select();
        return;
      }
      SA.allowSite(id, host);
    };
    input.addEventListener("keydown", e => e.key === "Enter" && add());
    list.append(el("div", { class: "fz-site-access-add" }, input, el("button", { type: "button", text: "Add", click: add })));
    help.append(list);
    if (open === id) {
      input.focus();
    }
  }

  function renderAddons(doc) {
    if (!doc.defaultView) {
      return;
    }
    let open = openList.get(doc) ?? "";
    if (open && SA.choice(open).mode === "sites") {
      openList.delete(doc);
      open = "";
    }
    for (const details of doc.querySelectorAll("addon-details")) {
      const addon = details.closest("addon-card")?.addon;
      const old = details.querySelectorAll(".fz-site-access-row, .fz-site-access-help");
      const key = `${SA.enabled()}|${addon?.id}|${JSON.stringify(SA.choice(addon?.id ?? ""))}|${open}`;
      if (old.length && details.fzSiteAccessKey === key) {
        continue;
      }
      old.forEach(n => n.remove());
      details.fzSiteAccessKey = key;
      if (!SA.enabled() || addon?.type !== "extension" || !SA.canRunOn(addon.id)) {
        continue;
      }
      const anchor =
        details.querySelector(".addon-detail-row-author") ||
        details.querySelector(".addon-detail-row-version") ||
        details.querySelector(".addon-detail-row-lastUpdated");
      if (!anchor) {
        continue;
      }
      const { row, help, el, choice } = siteAccessRow(doc, addon.id);
      anchor.before(row, help);
      renderSites(doc, addon.id, help, el, choice, open);
    }
  }

  // ---- changes ----

  function onChange() {
    syncRoot();
    for (const doc of docs) {
      try {
        renderAddons(doc);
      } catch (e) {
        log(e);
      }
    }
  }
  SA.addListener(onChange);
  Services.prefs.addObserver(SA.PREF, onChange);
  window.addEventListener("unload", () => Services.prefs.removeObserver(SA.PREF, onChange));
  syncRoot();
  for (const tab of gBrowser.tabs) {
    if (tab.linkedBrowser.currentURI?.spec.startsWith("about:addons")) {
      watchAddons(tab.linkedBrowser);
    }
  }
})();
