// ==UserScript==
// @name           Firefox-Zen Setup
// @description    First-run setup: full-window slides for import, layout, colors, spaces and more
// @include        main
// ==/UserScript==

// Shown once on a fresh install, after the first-start restart (the theme's
// styles only load from then on). firefox-zen.setup.version is 0 until it's
// done (JS/firefox-zen-settings.uc.js decides that, and sets it for existing
// users before they could see it). Settings' Run setup again opens it any
// time (window.FirefoxZenSetup.open()).
//
// One layer over the whole window with a row of slides. Every choice is
// written right away with the Settings tab's own writes
// (window.FirefoxZenSettings), so the window behind changes as you go and
// Undo/Reset/settings files cover it. Spaces are created when you leave the
// Spaces slide. Skipping keeps whatever was picked so far.

(function () {
  "use strict";

  const ROOT_ID = "fz-setup";
  const HTML_NS = "http://www.w3.org/1999/xhtml";
  const { FzColors } = ChromeUtils.importESModule("chrome://userscripts/content/firefox-zen-colors.sys.mjs");
  const { FzSchemeCard } = ChromeUtils.importESModule("chrome://userscripts/content/firefox-zen-scheme-card.sys.mjs");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const IS_MAC = AppConstants.platform === "macosx";
  const ALT_LABEL = IS_MAC ? "Option" : "Alt";

  const SPACE_ICONS = ["🏠", "💼", "🎮", "📚", "🎵", "🛒", "✈️", "🧪", "🎨", "💻", "📰", "🎬", "🍳", "💬", "📝", "🌱", "☕", "🚀"];
  const STARTER_SPACES = [
    { name: "Personal", icon: "🏠" },
    { name: "Work", icon: "💼" },
  ];
  const MAX_SPACES = 6;

  const settings = () => window.FirefoxZenSettings;
  const spaces = () => window.FirefoxZenSpaces;

  let root = null;
  let index = 0;
  let slides = [];
  let syncers = [];
  // Rows of the Spaces slide: { id (once created), name, icon }
  let spaceRows = [];

  function h(tag, attrs = {}, ...children) {
    const el = document.createElementNS(HTML_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) {
        continue;
      }
      if (k === "text") {
        el.textContent = v;
      } else if (typeof v === "function") {
        el.addEventListener(k.replace(/^on/, ""), v);
      } else {
        el.setAttribute(k, v === true ? "" : v);
      }
    }
    el.append(...children.filter(c => c != null && c !== false));
    return el;
  }

  const sync = () => syncers.forEach(fn => fn());

  // ---- pieces ----

  // A feature with its switch: preview, title, one line, switch. The
  // previews are the Settings tab's ([data-on] drives them, theme/settings.css).
  function switchCard({ pref, title, text, preview, unavailable }) {
    const input = h("input", {
      type: "checkbox",
      class: "fz-switch",
      "aria-label": title,
      onchange: () => settings().setOn(pref, input.checked),
    });
    const note = h("span", { class: "fz-setup-note", hidden: true });
    const card = h(
      "label",
      { class: "fz-setting fz-setup-card", "data-pref": pref },
      preview && h("div", { class: "fz-setup-card-preview" }, settings().buildPreview(preview)),
      h(
        "span",
        { class: "fz-setup-card-body" },
        h("span", { class: "fz-setup-card-title", text: title }),
        h("span", { class: "fz-setup-card-text", text }),
        note
      ),
      input
    );
    syncers.push(() => {
      const on = settings().isOn(pref);
      const why = unavailable?.();
      input.checked = on;
      input.disabled = !!why;
      card.toggleAttribute("data-on", on);
      card.toggleAttribute("data-disabled", !!why);
      note.hidden = !why;
      note.textContent = why || "";
    });
    return card;
  }

  function primary(text, onclick) {
    return h("button", { type: "button", class: "fz-setup-button fz-setup-primary", text, onclick });
  }

  function secondary(text, onclick) {
    return h("button", { type: "button", class: "fz-setup-button", text, onclick });
  }

  function slide({ id, title, text, content, wide = false }) {
    return h(
      "section",
      { class: "fz-setup-slide", "data-slide": id, "data-wide": wide, "aria-label": title },
      h(
        "div",
        { class: "fz-setup-inner" },
        h(
          "header",
          { class: "fz-setup-head" },
          h("h1", { class: "fz-setup-title", text: title }),
          text && h("p", { class: "fz-setup-text", text })
        ),
        content
      )
    );
  }

  // ---- slides ----

  function welcomeSlide() {
    return slide({
      id: "welcome",
      title: "Welcome to Firefox-Zen",
      text: "Firefox-Zen gives Firefox vertical tabs, Spaces and a calmer window. Setup takes a minute, and you can change everything later in Settings.",
      content: h(
        "div",
        { class: "fz-setup-welcome" },
        h("img", { class: "fz-setup-logo", src: "chrome://branding/content/about-logo.svg", alt: "" }),
        h("div", { class: "fz-setup-actions" }, primary("Get started", () => go(1)))
      ),
    });
  }

  function importSlide() {
    const status = h("p", { class: "fz-setup-status", role: "status" });
    // Firefox's own wizard, in its own window like at Firefox's first run:
    // showMigrationWizard would open it in a Settings tab, behind this layer.
    const run = () => {
      try {
        Services.ww.openWindow(
          window,
          "chrome://browser/content/migration/migration-dialog-window.html",
          "_blank",
          "dialog,centerscreen,resizable=no",
          { options: { entrypoint: window.MigrationUtils?.MIGRATION_ENTRYPOINTS?.FIRSTRUN } }
        );
        status.textContent = "Firefox's import is also under Bookmarks ▸ Manage bookmarks ▸ Import and Backup.";
      } catch (e) {
        console.error("Firefox-Zen setup: import failed", e);
        status.textContent = "Couldn't open Firefox's import. Try Bookmarks ▸ Manage bookmarks ▸ Import and Backup.";
      }
    };
    const kinds = [
      ["bookmark", "Bookmarks"],
      ["passwords", "Passwords"],
      ["history", "History"],
      ["extension", "Extensions"],
    ];
    return slide({
      id: "import",
      title: "Bring your stuff",
      text: "Bring over bookmarks, passwords and history from Chrome, Edge, Safari or another Firefox profile.",
      content: h(
        "div",
        { class: "fz-setup-import" },
        h(
          "div",
          { class: "fz-setup-import-list", "aria-hidden": "true" },
          ...kinds.map(([icon, label]) =>
            h("div", { class: "fz-setup-import-row" }, h("i", { class: "fz-setup-icon", "data-icon": icon }), h("span", { text: label }))
          )
        ),
        h("div", { class: "fz-setup-actions" }, primary("Import…", run), secondary("Not now", () => go(index + 1))),
        status
      ),
    });
  }

  function layoutSlide() {
    const { layouts } = settings();
    const preview = h(
      "div",
      { class: "fz-mock fz-layout-mock fz-setup-layout-preview", "aria-hidden": "true" },
      h(
        "div",
        { class: "fz-mock-body" },
        h("div", { class: "fz-mock-side" }, h("span"), h("span"), h("span"), h("span")),
        h("div", { class: "fz-mock-page" })
      )
    );
    const tiles = layouts.map(l =>
      h(
        "button",
        {
          type: "button",
          role: "radio",
          class: "fz-layout-tile",
          "data-layout": l.id,
          title: l.hint,
          "aria-label": `${l.group}: ${l.label}`,
          onclick: () => {
            settings().applyLayout(l);
            sync();
          },
          onmouseenter: () => showLayout(l),
          onfocus: e => e.currentTarget.matches(":focus-visible") && showLayout(l),
          onmouseleave: () => showLayout(settings().currentLayout()),
          onblur: () => showLayout(settings().currentLayout()),
        },
        h(
          "div",
          { class: `fz-mock fz-layout-mock fz-layout-${l.id}`, "aria-hidden": "true" },
          h(
            "div",
            { class: "fz-mock-body" },
            h("div", { class: "fz-mock-side" }, h("span"), h("span"), h("span")),
            h("div", { class: "fz-mock-page" })
          )
        ),
        h("span", { class: "fz-layout-label", text: l.label })
      )
    );
    const hint = h("p", { class: "fz-setup-hint" });
    function showLayout(l) {
      for (const layout of layouts) {
        preview.classList.toggle(`fz-layout-${layout.id}`, layout === l);
      }
      hint.textContent = l?.hint ?? "Pick a layout for the tabs sidebar.";
    }
    const groups = [...new Set(layouts.map(l => l.group))].map(group =>
      h(
        "div",
        { class: "fz-layout-group", "data-count": layouts.filter(l => l.group === group).length },
        h("span", { class: "fz-layout-group-title", text: group }),
        h("div", { class: "fz-layout-group-tiles" }, ...tiles.filter((_, i) => layouts[i].group === group))
      )
    );
    syncers.push(() => {
      const current = settings().currentLayout();
      tiles.forEach((tile, i) => tile.setAttribute("aria-checked", String(layouts[i] === current)));
      if (!root?.querySelector(".fz-layout-tile:is(:hover, :focus-visible)")) {
        showLayout(current);
      }
    });
    return slide({
      id: "layout",
      title: "Your layout",
      text: "How the tabs sidebar shows. Auto-hide slides it out when you hover the window edge.",
      wide: true,
      content: h(
        "div",
        { class: "fz-setup-layout" },
        h(
          "div",
          { class: "fz-setup-layout-pick" },
          h("div", { class: "fz-setup-layout-stage" }, preview, hint),
          h("div", { class: "fz-layout-tiles", role: "radiogroup", "aria-label": "Sidebar layout" }, ...groups)
        ),
        h(
          "div",
          { class: "fz-setup-cards" },
          switchCard({
            pref: "sidebar-urlbar",
            title: "Address bar in sidebar",
            text: "Move the address bar to the top of the sidebar.",
            preview: "sidebarurl",
            unavailable: () => settings().currentLayout()?.icons && "Needs the Full or Expand on hover layout.",
          }),
          switchCard({
            pref: "floating-urlbar",
            title: "Floating address bar",
            text: "Ctrl+T opens a centered command bar instead of a New Tab page.",
            preview: "urlbar",
          })
        )
      ),
    });
  }

  function colorsSlide() {
    const { buildSchemeTile } = settings();
    const art = h("div", { class: "fz-setup-card-art" });
    const caption = h("p", { class: "fz-setup-card-name" });
    const status = h("p", { class: "fz-setup-hint", role: "status" });
    const tiles = h("div", { class: "fz-setup-scheme-tiles", role: "radiogroup", "aria-label": "Color scheme" });
    const editor = settings().buildSchemeEditor();
    // The scheme as this window shows it: an unsaved draft in its place
    const asShown = id => {
      const scheme = FzColors.schemeById(id) ?? FzColors.activeScheme();
      return window.FirefoxZenColors?.withDraft(scheme) ?? scheme;
    };
    // Firefox theme has no colors of its own to put on a card
    const hasCard = scheme => !!FzColors.palette(scheme, scheme.mode || "light");
    // The tile under the pointer or keyboard focus (asked each time: tiles
    // are rebuilt under the pointer without a pointerleave)
    const hoveredId = () =>
      tiles.querySelector(".fz-scheme-tile[data-scheme]:is(:hover, :focus-visible)")?.dataset.scheme ?? null;
    let shownKey = "";
    let drawing = 0;
    let drawTimer = 0;

    // The shown scheme's card, as posted
    const run = async (action, done) => {
      try {
        const scheme = asShown(settings().shownScheme());
        const result = await action(scheme, await settings().cardPng(scheme));
        if (result !== null) {
          status.textContent = done(result);
        }
      } catch (e) {
        console.error(e);
        status.textContent = `Couldn't do that: ${e.message}`;
      }
    };
    const share = h(
      "div",
      { class: "fz-setup-actions" },
      secondary("Save…", () => run((scheme, png) => settings().saveCard(scheme, png), name => `Saved ${name}.`)),
      primary("Copy image", () => run((_, png) => settings().copyCard(png), () => "Copied. Paste it anywhere."))
    );

    function showCard() {
      const hoverId = hoveredId();
      const scheme = asShown(hoverId ?? settings().shownScheme());
      share.hidden = hoverId !== null || !hasCard(scheme);
      const key = JSON.stringify(scheme);
      if (key === shownKey) {
        return;
      }
      shownKey = key;
      caption.textContent = scheme.name;
      clearTimeout(drawTimer);
      if (!hasCard(scheme)) {
        drawing++;
        art.replaceChildren(
          h(
            "div",
            { class: "fz-setup-card-empty" },
            h("img", { src: "chrome://branding/content/about-logo.svg", alt: "" }),
            h("span", { text: "Firefox's own colors. Pick a scheme or make one with New to get a card you can share." })
          )
        );
        return;
      }
      // Editing (dragging on the wheel) changes it many times a second
      drawTimer = setTimeout(async () => {
        const ticket = ++drawing;
        try {
          const canvas = await FzSchemeCard.drawCard(document, scheme);
          if (ticket === drawing) {
            canvas.setAttribute("role", "img");
            canvas.setAttribute("aria-label", `${scheme.name} card`);
            art.replaceChildren(canvas);
          }
        } catch (e) {
          console.error("Firefox-Zen setup: card failed", e);
        }
      }, 60);
    }

    const pick = id => {
      settings().pickScheme(id);
      status.textContent = "";
      sync();
    };

    const extraTile = (label, title, className, onclick) =>
      h(
        "button",
        { type: "button", class: `fz-scheme-tile fz-scheme-add ${className}`, title, "aria-label": title, onclick },
        h("div", { class: "fz-scheme-mock", "aria-hidden": "true" }),
        h("span", { class: "fz-scheme-label", text: label })
      );
    const addTile = extraTile("New", "New scheme from the one you have now", "", () => {
      settings().newScheme();
      status.textContent = "";
      sync();
    });
    const importTile = extraTile("Import", "Add a scheme from a shared card image", "fz-scheme-import", async () => {
      await settings().importCard();
      sync();
    });

    for (const type of ["pointerover", "pointerleave", "focusin", "focusout"]) {
      // After the event: focusout's target still matches :focus-visible
      tiles.addEventListener(type, () => setTimeout(showCard));
    }

    const modes = settings().colorModes.map(c =>
      h("button", {
        type: "button",
        role: "radio",
        class: "fz-chip",
        "data-key": c.key,
        text: c.label,
        onclick: () => {
          settings().setColorMode(c.key);
          sync();
        },
      })
    );

    // Tiles are rebuilt only when a scheme changes
    let listKey = "";
    syncers.push(() => {
      const drafts = window.FirefoxZenColors;
      const list = FzColors.allSchemes().map(x => drafts?.withDraft(x) ?? x);
      const key = JSON.stringify([list, list.map(x => !!drafts?.draft(x.id))]);
      if (key !== listKey) {
        listKey = key;
        tiles.replaceChildren(
          ...list.map(scheme => {
            const tile = buildSchemeTile(scheme, pick);
            if (drafts?.draft(scheme.id)) {
              tile.setAttribute("data-unsaved", "");
            }
            return tile;
          }),
          addTile,
          importTile
        );
      }
      const picked = settings().shownScheme();
      for (const tile of tiles.querySelectorAll(".fz-scheme-tile[data-scheme]")) {
        tile.setAttribute("aria-checked", String(tile.dataset.scheme === picked));
      }
      const mode = settings().colorMode();
      for (const chip of modes) {
        chip.setAttribute("aria-checked", String(chip.dataset.key === mode));
      }
      editor.sync();
      showCard();
    });

    return slide({
      id: "colors",
      title: "Pick your colors",
      text: "Colors for the whole window, tuned for light and dark. Make your own with New, and share it as a card.",
      wide: true,
      content: h(
        "div",
        { class: "fz-setup-colors" },
        h(
          "div",
          { class: "fz-setup-colors-pick" },
          tiles,
          h(
            "div",
            { class: "fz-option" },
            h("span", { class: "fz-option-label", text: "Mode" }),
            h("span", { class: "fz-chips", role: "radiogroup", "aria-label": "Mode" }, ...modes)
          ),
          editor.el
        ),
        h("figure", { class: "fz-setup-card-figure" }, art, caption, share, status)
      ),
    });
  }

  function spacesSlide() {
    const list = h("div", { class: "fz-setup-space-list" });
    const add = secondary("+ Add space", () => {
      const used = new Set(spaceRows.map(r => r.icon));
      spaceRows.push({ id: null, name: "", icon: SPACE_ICONS.find(i => !used.has(i)) ?? SPACE_ICONS[0] });
      renderRows();
      list.lastElementChild?.querySelector("input")?.focus();
    });
    let picking = null;

    function renderRows() {
      list.replaceChildren(
        ...spaceRows.map((row, i) => {
          const icon = h("button", {
            type: "button",
            class: "fz-setup-space-icon",
            text: row.icon,
            title: "Change icon",
            "aria-label": "Change icon",
            "aria-expanded": String(picking === i),
            onclick: () => {
              picking = picking === i ? null : i;
              renderRows();
            },
          });
          const name = h("input", {
            type: "text",
            class: "fz-text fz-setup-space-name",
            value: row.name,
            placeholder: `Space ${i + 1}`,
            "aria-label": "Space name",
            maxlength: "40",
            oninput: () => (row.name = name.value),
          });
          const remove =
            !row.id &&
            spaceRows.length > 1 &&
            h("button", {
              type: "button",
              class: "fz-setup-space-remove",
              text: "×",
              title: "Remove",
              "aria-label": "Remove",
              onclick: () => {
                spaceRows.splice(i, 1);
                picking = null;
                renderRows();
              },
            });
          const picker =
            picking === i &&
            h(
              "div",
              { class: "fz-setup-icon-picker", role: "listbox", "aria-label": "Icon" },
              ...SPACE_ICONS.map(emoji =>
                h("button", {
                  type: "button",
                  role: "option",
                  text: emoji,
                  "aria-selected": String(emoji === row.icon),
                  onclick: () => {
                    row.icon = emoji;
                    picking = null;
                    renderRows();
                  },
                })
              )
            );
          return h("div", { class: "fz-setup-space" }, h("div", { class: "fz-setup-space-row" }, icon, name, remove), picker);
        })
      );
      add.hidden = spaceRows.length >= MAX_SPACES;
    }

    const editor = h("div", { class: "fz-setup-spaces-editor" }, list, add);
    syncers.push(() => {
      editor.hidden = !settings().isOn("spaces");
      if (!list.children.length) {
        renderRows();
      }
    });

    return slide({
      id: "spaces",
      title: "Spaces",
      text: "Separate sets of tabs for work, personal and anything else, switched from the bar under the sidebar.",
      content: h(
        "div",
        { class: "fz-setup-spaces" },
        switchCard({
          pref: "spaces",
          title: "Use Spaces",
          text: "Lock a space with a password from + in the footer.",
          preview: "spaces",
        }),
        editor
      ),
    });
  }

  function extrasSlide() {
    return slide({
      id: "extras",
      title: "A few extras",
      text: "Turn on what you like. They're all in Settings too.",
      wide: true,
      content: h(
        "div",
        { class: "fz-setup-cards fz-setup-grid" },
        switchCard({
          pref: "glance",
          title: "Glance",
          text: `${ALT_LABEL}+click a link to peek at it in a floating window.`,
          preview: "glance",
        }),
        switchCard({
          pref: "touches",
          title: "Touches",
          text: "Restyle any website from the sparkle button in the address bar.",
          preview: "touches",
        }),
        switchCard({
          pref: "tab-unload",
          title: "Unload tabs",
          text: "Free memory by unloading tabs you haven't used for a while.",
          preview: "unload",
        }),
        switchCard({
          pref: "compact-toolbar",
          title: "Compact toolbar",
          text: "Hide the toolbar until you hover the top of the window.",
          preview: "compact",
        })
      ),
    });
  }

  function doneSlide() {
    return slide({
      id: "done",
      title: "You're set",
      text: "Settings and the Library open from the Firefox-Zen button in the toolbar. You can change all of this there, or run setup again.",
      content: h(
        "div",
        { class: "fz-setup-done" },
        h("div", { class: "fz-setup-check", "aria-hidden": "true" }),
        h("div", { class: "fz-setup-actions" }, primary("Start browsing", () => close()))
      ),
    });
  }

  // ---- spaces ----

  function initSpaceRows() {
    const existing = settings().isOn("spaces") ? (spaces()?.list() ?? []).filter(s => !s.private) : [];
    spaceRows = existing.length
      ? existing.map(s => ({ id: s.id, name: s.name, icon: s.icon || SPACE_ICONS[0] }))
      : STARTER_SPACES.map(s => ({ id: null, ...s }));
  }

  // Creates or renames the rows' spaces. Run again later, it only changes
  // what changed. Rows taken out are never spaces yet.
  function applySpaces() {
    const api = spaces();
    if (!api || !settings().isOn("spaces")) {
      return;
    }
    // Turning Spaces on made one space ("Home"): the first row takes it.
    if (!spaceRows.some(r => r.id)) {
      const made = api.list().filter(s => !s.private);
      if (made.length === 1 && spaceRows.length) {
        spaceRows[0].id = made[0].id;
      }
    }
    const known = new Set(api.list().map(s => s.id));
    spaceRows.forEach((row, i) => {
      if (!row.id || !known.has(row.id)) {
        row.id = api.create();
      }
      api.rename(row.id, row.name.trim() || `Space ${i + 1}`);
      api.setIcon(row.id, row.icon);
    });
  }

  // ---- navigation ----

  function go(to) {
    if (!root) {
      return;
    }
    to = Math.max(0, Math.min(slides.length - 1, to));
    if (slides[index]?.dataset.slide === "spaces" && to !== index) {
      applySpaces();
    }
    index = to;
    const track = root.querySelector(".fz-setup-track");
    track.style.transform = `translateX(${-index * 100}%)`;
    slides.forEach((s, i) => {
      s.inert = i !== index;
      s.toggleAttribute("data-current", i === index);
    });
    root.querySelectorAll(".fz-setup-dot").forEach((d, i) => d.setAttribute("aria-current", String(i === index)));
    const last = index === slides.length - 1;
    root.querySelector(".fz-setup-back").toggleAttribute("data-invisible", index === 0);
    root.querySelector(".fz-setup-next").toggleAttribute("data-invisible", index === 0 || last);
    root.querySelector(".fz-setup-skip").toggleAttribute("data-invisible", last);
    root.querySelector(".fz-setup-step").textContent = index > 0 && !last ? `${index} of ${slides.length - 2}` : "";
    // Focus the slide's picked option, else its first control (not the
    // page behind)
    const target =
      slides[index].querySelector('[role="radio"][aria-checked="true"]') ??
      slides[index].querySelector("button:not([hidden]):not(:disabled), input:not(:disabled)");
    (target ?? root).focus({ preventScroll: true });
  }

  function onKey(e) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      skip();
      return;
    }
    const typing = e.target.localName === "input" && e.target.type === "text";
    if (typing || e.altKey || e.ctrlKey || e.metaKey) {
      return;
    }
    if (e.key === "ArrowRight" || e.key === "PageDown") {
      e.preventDefault();
      go(index + 1);
    } else if (e.key === "ArrowLeft" || e.key === "PageUp") {
      e.preventDefault();
      go(index - 1);
    }
  }

  function skip() {
    const ok = Services.prompt.confirm(
      window,
      "Skip setup",
      "Skip the rest of setup? What you picked so far stays, and Settings has Run setup again."
    );
    if (ok) {
      close();
    }
  }

  // ---- open / close ----

  function isOpen() {
    return !!root;
  }

  function open() {
    if (root || !settings()?.buildPreview) {
      return;
    }
    window.FirefoxZenLibrary?.close();
    syncers = [];
    index = 0;
    initSpaceRows();
    slides = [welcomeSlide(), importSlide(), layoutSlide(), colorsSlide(), spacesSlide(), extrasSlide(), doneSlide()];

    const dots = slides.map((_, i) =>
      h("button", {
        type: "button",
        class: "fz-setup-dot",
        "aria-label": `Go to step ${i + 1}`,
        onclick: () => go(i),
      })
    );

    root = h(
      "div",
      {
        id: ROOT_ID,
        role: "dialog",
        "aria-modal": "true",
        "aria-label": "Firefox-Zen setup",
        tabindex: "-1",
        onkeydown: onKey,
      },
      h(
        "div",
        { class: "fz-setup-top" },
        h("span", { class: "fz-setup-brand", text: "Firefox-Zen" }),
        h("span", { class: "fz-setup-step" }),
        h("button", { type: "button", class: "fz-setup-link fz-setup-skip", text: "Skip setup", onclick: skip })
      ),
      h("div", { class: "fz-setup-viewport" }, h("div", { class: "fz-setup-track" }, ...slides)),
      h(
        "div",
        { class: "fz-setup-bottom" },
        h("button", { type: "button", class: "fz-setup-button fz-setup-back", text: "Back", onclick: () => go(index - 1) }),
        h("div", { class: "fz-setup-dots" }, ...dots),
        h("button", { type: "button", class: "fz-setup-button fz-setup-primary fz-setup-next", text: "Next", onclick: () => go(index + 1) })
      )
    );
    (document.body ?? document.documentElement).append(root);
    document.documentElement.setAttribute("fz-setup-open", "");

    Services.prefs.addObserver("firefox-zen.", prefObserver);
    Services.prefs.addObserver("sidebar.", prefObserver);
    // Firefox's sidebar button expands/collapses a moment after a layout is
    // picked (it animates): pick up the end state.
    const tabs = document.getElementById("tabbrowser-tabs");
    if (tabs) {
      expandedObserver.observe(tabs, { attributes: true, attributeFilter: ["expanded"] });
    }
    window.addEventListener("FzSpacesChanged", sync);
    sync();
    go(0);
    if (!reducedMotion.matches) {
      root.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: "ease-out" });
    }
  }

  const prefObserver = { observe: () => sync() };
  const expandedObserver = new MutationObserver(() => sync());

  function close() {
    if (!root) {
      return;
    }
    applySpaces();
    Services.prefs.setIntPref(settings().setupPref, settings().setupVersion);
    Services.prefs.removeObserver("firefox-zen.", prefObserver);
    Services.prefs.removeObserver("sidebar.", prefObserver);
    expandedObserver.disconnect();
    window.removeEventListener("FzSpacesChanged", sync);
    const old = root;
    root = null;
    syncers = [];
    slides = [];
    document.documentElement.removeAttribute("fz-setup-open");
    const done = () => {
      old.remove();
      pulseButton();
    };
    if (reducedMotion.matches) {
      done();
    } else {
      old
        .animate([{ opacity: 1 }, { opacity: 0, transform: "scale(1.02)" }], { duration: 220, easing: "ease-in", fill: "forwards" })
        .finished.catch(() => {})
        .then(done);
    }
    gBrowser.selectedBrowser?.focus();
  }

  // Shows where Settings is now.
  function pulseButton() {
    const button = document.getElementById("firefox-zen-settings-button");
    if (!button || reducedMotion.matches) {
      return;
    }
    button.animate(
      [
        { transform: "scale(1)", filter: "none" },
        { transform: "scale(1.25)", filter: "drop-shadow(0 0 6px var(--fz-accent))" },
        { transform: "scale(1)", filter: "none" },
      ],
      { duration: 700, iterations: 3, easing: "ease-in-out" }
    );
  }

  window.FirefoxZenSetup = { open, close, isOpen, sync: () => root && sync() };

  // ---- first run ----
  async function maybeOpen() {
    await window.delayedStartupPromise;
    const api = settings();
    if (!api?.setupPref || window.closed) {
      return;
    }
    if (Services.prefs.getIntPref(api.setupPref, api.setupVersion) !== 0 || api.restartNeeded()) {
      return;
    }
    if (PrivateBrowsingUtils.isWindowPrivate(window) || spaces()?.ownPrivateId()) {
      return;
    }
    // One window shows it
    for (const win of Services.wm.getEnumerator("navigator:browser")) {
      if (win !== window && win.FirefoxZenSetup?.isOpen()) {
        return;
      }
    }
    open();
  }
  maybeOpen().catch(e => console.error("Firefox-Zen setup:", e));
})();
