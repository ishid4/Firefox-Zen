# Firefox-Zen: full reference
## Settings

Settings live in the Library's **Settings** tab, grouped by category (Core,
Tabs & spaces, Address bar, Layout, Browsing), each feature with a live preview
and a switch. Turning a feature on unfolds tips and its own options under it
(Library: pin limit; Spaces: footer size and private space auto-lock; Glance:
shortcut and size). The Firefox-Zen toolbar button opens the Library on
Settings, so it works on first startup, before Spaces and its footer are on.

- **Search** (top right) filters by anything a row shows: title, description,
  tips and option names. Esc clears it.
- A **dot** next to a title marks a setting changed from its default (the
  feature or any of its options); hover the row for **Reset**, which resets
  just that one.
- **Reset to defaults** and **Import…** show **Undo** next to the result.
- On first startup the settings script has to turn on two Firefox prefs the
  theme needs, which only take effect after a restart; a notification bar at
  the top of the window and the tab both show a **Restart now** button until
  then.

**Export…** / **Import…** at the bottom save and load every setting on that tab
as a small JSON file (`"format": "firefox-zen-settings"`), to share a setup or
move it to another profile. Importing skips keys it doesn't know (from a newer
version) and keeps numbers in range. Undo puts back what an import changed.
The file also lists which [mods](#mods) are on and their options (not the mods
themselves): importing turns on the ones installed there, except mods with a
script that profile hasn't trusted yet.

Everything needs the
[fx-autoconfig](https://github.com/MrOtherGuy/fx-autoconfig) loader (MPL-2.0):

- `utils/`: loader files that live in the profile (already in place).
- `program/`: copy these into the Firefox install folder once, as admin:
  - `program/config.js` → `C:\Program Files\Mozilla Firefox\config.js`
  - `program/defaults/pref/config-prefs.js` → `C:\Program Files\Mozilla Firefox\defaults\pref\config-prefs.js`

Then open `about:support`, click **Clear startup cache…**, and restart.

| Pref | Default | Effect |
| --- | --- | --- |
| `firefox-zen.compact-toolbar` | false | Hide the toolbar until hovered (with the address bar in the sidebar: the window controls hide too and the sidebar/page use the full window height) |
| `firefox-zen.compact-sidebar` | false | Hide the vertical tabs sidebar until its edge is hovered (the Auto-hide layouts in Settings → Sidebar) |
| `firefox-zen.window-border` | true | A thin frame in the toolbar's color around the page, with rounded corners (not in fullscreen) |
| `firefox-zen.window-border.width` | 6 | The window border's width in pixels (1-24) |
| `firefox-zen.spaces` | false | Zen-style Spaces (see below) |
| `firefox-zen.tab-sections` | true | Folders (and tabs you drag there) above a line, New Tab and new tabs below it; hover the sidebar for **Clear** (see below) |
| `firefox-zen.tab-unload` | false | [Unload tabs](#unload-tabs) you haven't used for a while, and set Firefox's own low-memory unloader |
| `firefox-zen.tab-unload.minutes` | 30 | Unload a tab after this many minutes unused (0-1440, 0 = only when memory is low); also `browser.tabs.min_inactive_duration_before_unload` |
| `firefox-zen.tab-unload.low-memory` | true | Firefox's low-memory unloader (`browser.tabs.unloadOnLowMemory`) |
| `firefox-zen.tab-unload.threshold-mb` | 200 | Windows: memory is low below this many MB of commit space (RAM + page file) free (`browser.low_commit_space_threshold_mb`, 50-16384) |
| `firefox-zen.tab-unload.keep-pinned` / `.keep-audio` | true / true | Keep pinned tabs and tabs playing sound loaded |
| `firefox-zen.tab-unload.exclude` | [] | Sites whose tabs never unload, subdomains and pages under them included (JSON list of hosts, or hosts with a path); in settings files, kept by Reset to defaults |
| `firefox-zen.performance` | false | [Performance](#performance): the Library's Performance tab measures memory and CPU by site, extension and Firefox-Zen; off, nothing runs |
| `firefox-zen.performance.interval` | 15 | How often Firefox is checked while Performance is on, in seconds: `5`, `15`, `30` or `60` (once a minute while you're away) |
| `firefox-zen.performance.view.page` / `.view.sort` / `.view.tables` | | What the Performance tab remembers: the page it shows, the Sites sort (`memory`, `cpu`, `growth`) and which charts show as a table; set by the tab itself |
| `firefox-zen.performance.alerts` | true | While Performance is on, a notification when a site goes over 1.5 GB, or a tab's lowest memory keeps climbing (400 MB an hour or more; twice that for a tab in use) |
| `firefox-zen.notifications.popups` | true | Bubbles above the Library button for new notifications; off, they only collect on the Notifications board |
| `firefox-zen.notifications.stack` | 3 | How many bubbles show at once: `1`, `3` or `5` |
| `firefox-zen.hide-sidebar-tools` | false | Hide Firefox's tools row at the bottom of the sidebar (Customize sidebar stays in the sidebar's right-click menu) |
| `firefox-zen.sidebar-urlbar` | false | Toolbar + address bar at the top of the sidebar. With "Expand sidebar on hover" it stays there and shows when the sidebar expands; otherwise it goes back to the top while the sidebar is collapsed. Also back on top while customizing the toolbar |
| `firefox-zen.floating-urlbar` | true | Open the address bar centered, like a command bar |
| `firefox-zen.urlbar-newtab` | true | No New Tab page, like Arc/Zen: Ctrl+T and the + buttons open the address bar (floating, if that's on) and what you pick opens in a new tab. Esc or clicking away cancels without creating a tab. Shift+click (new window), middle-click paste and the tab Spaces needs for an empty space still make a real tab |
| `firefox-zen.glance` | true | Alt+click a link to open it in a floating Glance window (see below) |
| `firefox-zen.glance.modifiers` | alt | Keys held while clicking a link to open Glance: `ctrl`, `alt`, `shift`, joined with `+` |
| `firefox-zen.glance.width` / `.height` | 700 / 940 | Glance size in thousandths of the content area (Settings sliders, or drag its edges) |
| `firefox-zen.touches` | true | [Touches](#touches): your own CSS for websites, from a button in the address bar |
| `firefox-zen.pins.max` | 9 | Most pinned tabs (1-36) |
| `firefox-zen.private-spaces.autolock-minutes` | 1 | Lock and hide every private space after this many idle minutes (0 = never) |
| `firefox-zen.show-folder-icons` | true | Arc folder icons on tab groups |
| `firefox-zen.download-cue` | true | A new download flies to the Library button, which ripples, shows a progress ring and opens on Downloads (see [Downloads](#downloads)) |
| `firefox-zen.download-cue.icon-seconds` | 7 | How long the Library button shows the downloads icon after a download starts (0-10, 0 = never) |
| `firefox-zen.show-menu-icons` | true | Icons in context menus |
| `firefox-zen.menu-customizer` | false | **Customize menu…** at the bottom of right-click menus (see [Customize menus](#customize-menus)) |
| `firefox-zen.menu-customizer.button` | true | Show **Customize menu…** in right-click menus; off, customized menus keep their changes |
| `firefox-zen.menu-customizer.menus` | {} | How each menu was customized: hidden, added and moved items (JSON by menu id); in settings files, kept by Reset to defaults |
| `firefox-zen.mods.enabled` | [] | Ids of the [mods](#mods) that are on (JSON); `firefox-zen.mods.trusted` lists the scripts confirmed to run |
| `firefox-zen.mods.safe-mode` | false | Load no mods on the next start (then clears itself) |
| `firefox-zen.mods.auto-update-check` | true | Check mods for updates at startup and once a day while Firefox stays open (**Check daily update** in the Mods tab) |

Settings → Sidebar → **Sidebar layout** sets the sidebar in one click:
**Always shown** (Full, Icons, Expand on hover) or **Auto-hide** (compact
sidebar: Full, Icons). The Icons layouts have no room for the address bar, so
picking one turns Address bar in sidebar off. While Settings is open the
sidebar shows the real layout, as a live preview (other Library views keep it
expanded for dragging). Each layout sets compact
sidebar, Firefox's `sidebar.visibility` and the expanded/collapsed state (as
Firefox's sidebar button does) together, and turns on vertical tabs if needed.
Compact sidebar and Firefox's own "Expand sidebar on hover" fight at the window
edge, so they never stay on together: turning on "Expand sidebar on hover"
while compact sidebar is on turns compact sidebar off.

Prefs that default to `true` are written by the settings script on first run.
Without the loader they stay unset and read as `false`.

### Spaces

Each unpinned tab belongs to one space; switching spaces hides the other
spaces' tabs (Firefox's own tab hiding, so Ctrl+Tab and the tab strip follow).
Pinned tabs are global "Pins" and show in every space.

- The **+** button opens a menu: Create Space, Create Folder (a new tab in a new
  tab group; Firefox asks for its name and color) and New Tab.
- While Spaces is on, Firefox's sidebar tools sit in one smaller row above the
  footer; hover its first/last visible button to scroll it, like the spaces row.
- Switch and manage spaces from the bar under the vertical tabs;
  right-click a space to rename it, change its icon, unload it (frees memory;
  tabs stay and reload when opened; the tab you're on stays loaded) or delete
  it (its tabs move to a neighboring space, nothing is closed).
- Right-click a space → **Set Container** (Firefox's own container list) to
  give it a default container: new tabs in that space (Ctrl+T, +) open in it.
  Existing tabs keep theirs (Firefox can't move a tab into a container without
  reopening it). The space's icon gets a bar in the container's color.
- Right-click a space → **Download Folder** → **Choose Folder…** gives it its
  own download folder: downloads from its tabs (even ones in the background)
  go there, Save Link/Page As starts there, and the Library's **Open
  downloads folder** opens it while you're in that space. **Firefox's
  Download Folder** goes back to Firefox's setting, which is also used when
  the folder doesn't exist. When Firefox asks where to save, its dialog starts
  in the space's folder (that also becomes Firefox's last-used folder). A
  private space's folder is kept in its encrypted data, so it can only be
  changed while it's unlocked. The folder isn't part of an exported normal space.
- Double-click a space's name or icon to rename it inline. Hover the space's
  name above its tabs for a **…** button with the space's menu.
- Right-click a space → **Export…** saves it as a `.fzspace` file (plain
  JSON: its name, icon, container name and its tabs with their back/forward
  history; folders aren't kept). **+** → **Import…** (or the Library's
  **New** menu) adds it back as a new space; a container with the same name is
  used if there is one. Private spaces export encrypted (below).
- Tab right-click menu → **Move to Space** moves the selected tab(s) to another
  (or a new) space.
- New tabs open in the current space; closing a space's last tab opens a fresh
  tab there.
- The space list is stored in `firefox-zen.spaces.list`; each tab's space and
  each window's current space are kept in the session, so they survive restarts.
- Turning Spaces off shows every tab again.
- Conflicts with other tab-hiding extensions (e.g. Simple Tab Groups).

#### Private spaces

**+** → **Create Private Space…** asks for a password and opens the space in
its own private window (private browsing is per window in Firefox). The
Library's **New** → **New Private Space…** does the same but stays in the
Library, with the new space unlocked there. Firefox writes nothing from it to
history, cookies, cache or the session file. Its tabs (with back/forward
history), cookies, name and icon, history and downloads list are saved instead
to `firefox-zen-private/<id>.json` in the profile, encrypted with AES-256-GCM
using a key derived from the password (PBKDF2-SHA256, 600,000 rounds), and
rewritten every few seconds while it changes.

- **Hidden by default**: every time Firefox starts, private spaces are hidden
  from the footer, the Library and **Move to Space**. Show or hide them with
  the Library's **Private** button, **+** → **Show/Hide Private Spaces**, or
  **Ctrl+Alt+P** (in every window at once). Hiding also locks them all.
  Creating one shows them. This only keeps them out of sight; it adds no
  security beyond the password.
- **Locked**: its real name and icon are encrypted, so it shows as
  "Private 1", "Private 2"… with a blurred icon and a padlock. Clicking its
  footer icon asks for the password and opens its private window.
- **Unlocking** (the Library's **Unlock…** or right-click → **Unlock…**) only
  decrypts it; no window opens. The Library then lists its tabs (kept up to
  date). Clicking the column's header, or one of its tabs, opens its window.
- **Locking**: middle-click its footer icon, the mask button on its Library
  column, or right-click → **Lock Space**. Closing its window keeps it
  unlocked (saved). Quitting Firefox locks it; after a restart every private
  space starts locked.
- **Auto-lock**: after `firefox-zen.private-spaces.autolock-minutes` minutes
  (default 1, 0 = off) with no keyboard or mouse input on the computer, every
  private space locks and they're hidden again.
- **Moving tabs**: drag tabs onto its Library column or footer button, or use
  the tab menu's **Move to Space** (a locked space asks for its password).
  Drag its tabs to another column, or use **Move to Space** in its window, to
  move them out, to a normal space or to another private space. A tab's
  history moves with it; visits it made before moving in stay in normal
  history. Container tabs lose their container.
- **Its own history and downloads**: pages its tabs visit and files they
  download are listed only there. In the Library's **History** and
  **Downloads**, pick it from the list next to the search box (it's there
  while it's unlocked, and a private space's own window starts on it);
  **All spaces** shows Firefox's own lists, without any private space's.
  Downloads still running work as usual there (pause, cancel, speed,
  progress); once Firefox drops them (its private windows closed) the saved
  entries can still be opened, shown in their folder or removed. A download
  still running when its window closes or the space locks is cancelled by
  Firefox and shows as **Interrupted**, with **Retry** (starts it again from
  its link, in the space) and remove.
- A private space's window's Library lists the other private spaces too
  (locked ones blurred, with **Unlock…**), so tabs can be dragged between
  them from there.
- Any window's Library shows an unlocked private space's tabs in their
  folders, as in its own window. Folding one there folds it in the space's
  window while that's open.
- From a private space's window, new spaces and imports are off (they'd only
  show in other windows); **Create Private Space…** still works. The downloaded files themselves are ordinary files on disk,
  not encrypted.
- Right-click a private space: **Rename Space…**, **Change Icon…** (both ask for the
  password if it's locked), **Change Password…**, **Clear and Lock…** (erases
  its tabs, history, downloads list and cookies; its name and password stay),
  **Export…** and **Delete Space…** (erases it all for good). Clear and
  Delete can also delete its downloaded files from disk.
- **Export / import**: **Export…** saves it, still encrypted, as a `.fzspace`
  file; **+** → **Import…** (or the Library's **New** menu) adds one to
  another profile or PC. Its password is needed to open it there too.
- It always opens in its own window: Firefox only supports private browsing
  per window, and forcing a private tab into a normal window crashes Firefox.
- Its history never shows up in other spaces. Its address bar still suggests
  your normal history and bookmarks.
- Several private spaces can be unlocked at once, but only one has its window
  open: private windows share one cookie jar, so opening another's window
  saves and closes the current one (it stays unlocked) to keep their cookies
  apart. For the same reason, opening a private space's window or locking one
  clears the cookies of any other private window (Ctrl+Shift+P) you have open,
  and the Library's **All spaces** downloads leave out those windows' downloads.
- The password can't be recovered. A weak one can be guessed by anyone who
  copies the file. Downloaded files, extensions allowed in private windows and
  Windows' page file are outside what this protects.

### Library

The Library is core (always on). The first button in the spaces footer, or
the Firefox-Zen toolbar button (on its Settings tab), opens it over the page. The
sidebar expands and stays out while it's open, with the Library next to it
(also with compact sidebar and expand-on-hover), and goes back to how it was
when it closes. Esc, the button again, or clicking a tab closes it.
Each view opens where you left it scrolled, after closing the Library or
going to another view (until Firefox closes).

**Spaces**: every space as a column with its folders and tabs, pinned tabs
(Pins, with a 3/12 count) on top.

- Drag a column's header to reorder spaces (the footer follows).
- Drag tabs between columns or within one; drop on a folder's header to put
  them in that folder. Ctrl+click / Shift+click picks several tabs to drag
  together.
- Drag a folder to move it, with all its tabs, to another space.
- With tab sections, each column has the sidebar's line: drop a tab above it
  to keep it there without a folder, or below it to make it a loose tab again.
- Drop tabs on Pins to pin them, or drag pinned tabs into a space.
- Drop tabs on **New space**, or on a space button in the footer.
- Click a space's icon for an icon picker, its name to rename it, its header
  to switch to it, ⋯ for container / unload / delete.
- Click a tab to go to it; middle-click or × closes it. Filter searches tab
  titles and addresses in every space.

**History**: by last visit, grouped by day, searchable, loads more as you
scroll. Click opens in the current space (Ctrl/middle-click: in the
background); drag an entry onto a space to open it there; × deletes it from
history.

**Downloads**: Firefox's downloads, newest first and grouped by day, with
progress, Pause / Resume / Cancel, Retry, Show in folder, search, Clear
finished and Open downloads folder. Click a finished download to open it.
Failed downloads (the ones that need Retry) are tinted yellow. Retry asks the
download's link again: when the link no longer works (an expired or signed
link answering HTTP 403, 404, 410...), the download stays on the list, failed,
with "Link no longer works" instead of saving the server's error page as the
file; **Go to Download Page** (right-click) gets a fresh link. Cancel, and
removing an unfinished download from the list (×, Delete, Clear), delete its
partial `.part` file and the empty placeholder Firefox made for it.

**Notifications**: a board of what Firefox-Zen has to tell you, newest first
and grouped by day: a new version (opens About) and a file VirusTotal flags
(opens its report; **Show in Downloads**). While some are unread the Library
button shows their count, even with the sidebar collapsed, bubbles stacked
above it show the newest ones (expanded sidebar, newest at the bottom, up to
1, 3 or 5 with "N more" above them; × dismisses one), and the button opens
the Library on the board. **Settings → Notifications** turns the bubbles off
(they still collect on the board), sets how many show at once, and **Send a
sample** sends an info, warning or alert sample in turn (kept in memory only). Opening the board marks them read; new ones stay
highlighted while it's open. **Clear read** and **Clear all** tidy it, × removes
one. They're kept in `chrome/.firefox-zen/notifications.json`, except a
private space's detection, which names nothing from the space and is kept in
memory only. A notification that's soon out of date (Performance's alerts)
can be timed: it goes away by itself, from the board, the count and the
bubbles, when its time is up.

### About and updates

The Library's **About** tab (between Settings and Close) shows the installed
version, the links (repository, issues, fx-autoconfig), the **Version history**
(the last three releases; older ones unfold), and two folded sections: **How
it works** (the loader, styles, mods, and every script in `chrome/JS` on one
line with what it does) and **Your changes**: files in the chrome folder that
aren't as Firefox-Zen shipped them (edited, added or missing). Scripts edited
by hand are marked in the script list too.

**Restore original files…** (in Your changes) puts back the installed
version's files as shipped: edited files get the original again and deleted
ones come back. Like an update it lists every file first, with a diff and a
checkbox each, and copies your versions to
`chrome/.firefox-zen/backups/restore-<version>-<time>/` before replacing
them. Files you added, `chrome/mods` and your settings stay; `version.json`
keeps its `repository` and `branch`. A git checkout gets the files of its
checked-out commit (`git checkout HEAD -- <files>`); downloaded files come from
the release's tag `v<version>` on GitHub, or from the branch while it's still
that version.

**Versions.** `chrome/version.json` holds the version, `MAJOR.MINOR.PATCH`:

- PATCH (1.0.**1**): fixes only.
- MINOR (1.**1**.0): new features or settings; existing settings keep working.
- MAJOR (**2**.0.0): something that needs you: the loader in `program/`
  changed (run the installer again), prefs were renamed or reset, or files
  moved in a way your edits may not survive.

A new version is released on `main` by raising `version` in `version.json`
and adding its entry at the top of `history`:

```json
{ "version": "1.2.0", "date": "2026-12-01", "firefox": "162.0", "notes": "- Added …\n- Fixed …" }
```

`firefox` is the Firefox version the release was tested on. About shows it
next to the Firefox that's running, marked **Tested** when the major versions
match and **Not tested yet** when Firefox is newer; Version history shows it
on each release that has one.

`notes` is a short bullet list (one `- ` line per change), with a sentence
or two before it for an important release; see `CLAUDE.md`, Release notes.

Then tag the release commit `v<version>` and push the tag
(`git tag v1.2.0 && git push origin v1.2.0`): restoring a downloaded-files
install fetches that tag's zip.

Every install sees it within a day; About shows the entries newer than the
installed version as "What's new", and the whole list as the version history. `repository` and `branch` say where updates come from: a fork changes
them there, and updates keep the local values.

**Checks.** Each time Firefox starts (once it has settled), and every 6 hours
while it runs, Firefox-Zen reads `version.json` on GitHub. The **Check at
startup** switch (`firefox-zen.update.auto-check`) turns this off: then it only
checks when you click **Check for updates**. When a newer version is there, it
goes on the Library's **Notifications** board (see [Library](#library)),
and the footer's Library button and the toolbar's Firefox-Zen button show an
update icon until About has been seen or the notification read; the About
button keeps a dot until the update is installed.

**Updating.**

- An install made with git (the installer's choice when git is there):
  **Update with git** runs `git pull --ff-only` in the chrome folder. git
  stops, and changes nothing, if your edits conflict with the update; commit
  or stash them first.
- Downloaded files: **Update…** downloads the branch's zip and lists every
  file it adds, changes or removes, with a diff and a checkbox each. Files you
  edited that the update also changes are listed first and unfolded; checked,
  they get the new version, unchecked they keep yours. Files you edited that
  the update doesn't change aren't touched. Every file replaced or removed is
  copied to `chrome/.firefox-zen/backups/<from>-to-<to>-<time>/` first.
  `chrome/mods` (but `mods/example`) is never touched.
  Firefox-Zen knows what it shipped from `chrome/.firefox-zen/installed.json`
  (a hash of each file). An install without one (made by the installer, or
  before 1.0.0) gets one at startup from the files on disk.
- Either way the new scripts load at the next start: **Restart now**. When
  the update changes the loader (`program/`, copied into Firefox's install
  folder, which Firefox-Zen can't write to), About says to run the installer
  again.

### Mods

Mods change or add to Firefox-Zen without editing its files. The Library's
**Mods** tab (above Settings) lists them with a switch each; changes apply
instantly, in every window.

- **Mods store** opens the [mods store](https://ishid4.github.io/Firefox-Zen-Mods/) in a tab.
- **Install…** → **From Folder…** or **From Zip…** copies a mod into
  `chrome/mods/<id>/`. Or put the folder there yourself and press **Reload**
  (which also reloads every mod's files after you edit them).
- On the [mods store](https://ishid4.github.io/Firefox-Zen-Mods/), **Install**
  installs a mod in one click (Firefox asks first, in the tab). A mod with a
  script is installed off and the Mods tab opens to turn it on. For a mod
  that's already installed the button opens the Mods tab, where an update is
  reviewed as below. Only that page can ask to install, and only mods from the
  store's own release (`JS/firefox-zen-store.sys.mjs`). To try a local copy of
  the store, set `firefox-zen.mods.store-dev` to `true` and restart:
  `http://localhost` and `127.0.0.1` then count as the store.
- Each row: **Folder** opens it, **Export…** zips it to share, **Remove…**
  deletes it and its options. Options unfold while the mod is on; a dot marks
  options changed from their defaults, with **Reset** on hover.
- Problems (bad `mod.json`, missing files, a script that threw) show in red on
  the row. A script that throws turns its mod off.
- A mod that breaks the browser: set `firefox-zen.mods.safe-mode` to `true` in
  about:config (or user.js) and restart. That start loads no mods (the pref
  clears itself), so it can be turned off or removed.

**Mods with a script run with full access to Firefox** (tabs, browsing data,
saved passwords, files). They start off, and the first time one is turned on
Firefox-Zen asks to confirm. Installing a new version asks again. Only turn on
scripts you trust. CSS-only mods turn on when installed.

#### Updates

A mod that lists an `updateURL` is checked for a newer version at startup and
once a day while Firefox stays open (**Check daily update** in the Mods tab turns that
off) and by **Check for updates**. A mod with an update gets an
**Update: x.y** badge, and the Library's Mods button a dot.

**Review update…** downloads it and shows, before anything changes:

- the installed and new versions and where it comes from;
- a warning when the mod's files were edited since it was installed or last
  updated (updating replaces the folder: **Export…** first to keep them), and
  when the update changes its script;
- every added, removed and changed file, with a line-by-line diff.

**Update** replaces the mod's folder and keeps it on (a mod with a script
doesn't ask for confirmation again: reviewing the changes is that); its options
are kept. **Cancel** leaves everything as it was. A failed check shows on the
mod's row.

#### Making a mod

Copy `chrome/mods/example` (a selected-tab accent bar plus a shortcut). The
folder name is the mod's id (lower-case letters, digits, `-`, `_`).

`mod.json`:

```json
{
  "name": "My Mod",
  "version": "1.0.0",
  "author": "you",
  "description": "What it does.",
  "homepage": "https://example.com",
  "updateURL": "https://example.com/my-mod/mod.json",
  "downloadURL": "https://example.com/my-mod/my-mod.zip",
  "styles": ["style.css"],
  "contentStyles": ["content.css"],
  "script": "mod.uc.js",
  "preview": "preview.png",
  "options": [
    { "type": "bool", "pref": "compact", "label": "Compact", "default": false },
    { "type": "number", "pref": "size", "label": "Size", "default": 32, "min": 16, "max": 64, "unit": "px" },
    { "type": "select", "pref": "side", "label": "Side", "default": "left",
      "choices": [{ "value": "left", "label": "Left" }, { "value": "right", "label": "Right" }] },
    { "type": "color", "pref": "accent", "label": "Accent", "default": "#7c5cff", "hint": "Shown under it." },
    { "type": "button", "pref": "clear", "label": "Clear the list", "text": "Clear", "confirm": "Clear it?" }
  ]
}
```

Every field is optional except that there must be something to load. Without
`styles` / `contentStyles` / `script` / `preview`, the files `style.css`,
`content.css`, `mod.uc.js` and `preview.png` (or `.svg`, `.jpg`, `.webp`) are
used when present.

- `updateURL` / `downloadURL` (both `https://`): where updates come from.
  `updateURL` is the newest `mod.json`; when its `version` is higher than the
  installed one (`1.10.0` > `1.9.2`), the mod has an update. The zip comes from
  that file's `downloadURL`, or this one. The zip holds the mod (its `mod.json`
  at the top, or in one folder), like **Export…** makes, and must contain the
  new version. Or it's a whole repository's zip with `#<folder>` at the end,
  the mod's folder inside it. The example mod updates from this repository
  that way, so pushing a higher `version` to `main` is a release:

  ```json
  "updateURL": "https://raw.githubusercontent.com/ishid4/Firefox-Zen/main/mods/example/mod.json",
  "downloadURL": "https://github.com/ishid4/Firefox-Zen/archive/refs/heads/main.zip#mods/example"
  ```

  For a mod in its own repository, drop the folder (`…/main.zip`); to publish
  only on purpose, point `downloadURL` at a release asset instead
  (`https://github.com/<you>/<repo>/releases/latest/download/my-mod.zip`).
- `styles`: CSS for the browser UI (each browser window).
- `contentStyles`: CSS for every document: web pages, about: pages and the
  browser UI. Scope it with `@-moz-document domain(example.com) { … }`.
- **Options** are stored as `firefox-zen.mods.<id>.<pref>`. While the mod is
  on, the browser window's `<html>` has `fz-mod-<id>`, each option as the
  variable `--mod-<id>-<pref>` (bool: `1`/`0`; number: with its unit when it's
  a CSS unit like `px`, `%`, `ms`), and bool/select options also as the
  attribute `fz-mod-<id>-<pref>` (present / the chosen value):

  ```css
  :root[fz-mod-my-mod-compact] #tabbrowser-tabs { --tab-min-height: var(--mod-my-mod-size); }
  ```

  There are five kinds of option (`chrome/mods/example` uses all five). Every
  option has `type`, `pref` (lower-case letters, digits, `-`, `_`; unique in
  the mod), and optionally `label` (defaults to `pref`) and `hint` (a line
  under it). The other fields depend on the type:

  | `type` | Control | Fields | Stored as | In CSS (`<id>` / `<pref>` from the mod) |
  | --- | --- | --- | --- | --- |
  | `bool` | Switch | `default`: `true` / `false` (false) | bool pref | `--mod-<id>-<pref>: 1` or `0`; attribute `fz-mod-<id>-<pref>` while on |
  | `number` | Number box (Enter, blur or the arrows apply it; out of range snaps back) | `min` (0), `max` (100), `default` (min), `unit`: text after the box | int pref | `--mod-<id>-<pref>: 12px` (unit added when it's `px` `em` `rem` `%` `vw` `vh` `ms` `s` `deg` `ch` `ex`, else just `12`) |
  | `select` | Dropdown | `choices`: list of `{ "value", "label" }` or plain strings (at least one); `default`: one of the values (the first) | string pref | `--mod-<id>-<pref>: <value>`; attribute `fz-mod-<id>-<pref>="<value>"` |
  | `color` | Color picker | `default`: `#rrggbb` (`#000000`) | string pref | `--mod-<id>-<pref>: #rrggbb` |
| `button` | Button | `text`: the button's caption (`Run`); `confirm`: a question asked first (none) | nothing | nothing: it calls the script's `mod.onButton("<pref>", fn)` in the window it was clicked in |

  Defaults in brackets apply when a field is missing. A script reads the
  others with `mod.pref("<pref>")`: a boolean, a number or a string. A button
  needs a script: its handler may be async, and a string it returns shows as
  the Mods tab's status line (errors show there too).
- `script` runs once in each browser window with `mod` in scope; window
  globals (`gBrowser`, `document`, `Services`) work as usual. Register what you
  add through `mod`, so turning the mod off undoes it:

  | `mod.` | |
  | --- | --- |
  | `id`, `name`, `version`, `dir`, `window` | About the mod |
  | `pref(name)` / `setPref(name, value)` | Read / write an option |
  | `onPrefChange(fn)` | `fn(name)` when an option changes |
  | `onButton(name, fn)` | `fn()` when the button option `name` is clicked |
  | `listen(target, type, fn, options)` | `addEventListener`, removed when off |
  | `addStyle(css)` | CSS for this window; returns a remover |
  | `onCleanup(fn)` | Anything else to undo when off |
  | `url(path)` | `file://` URL of a file in the mod's folder |
  | `log(...)` | `console.log` tagged with the mod |

  Turning the mod off, Reload, or reinstalling runs the cleanups (last first)
  and runs the script again when it's back on.

### Pins

At most 9 pinned tabs by default (Settings → Library, `firefox-zen.pins.max`). The tab right-click menu shows the count next to
Pin Tab / Unpin Tab (e.g. 3/9), and Pin Tab is disabled once they're full;
dragging a tab into the pinned area or onto the Library's Pins does nothing
then. Windows restored from a session keep all their pinned tabs.

Dragging a tab over the pinned tabs opens an empty tile where it will go;
dropping it there pins it in that spot.

### Downloads

A download you start flies, as its file icon, from where you clicked to the
Library button in the spaces footer, which ripples and shows the downloads
icon for a few seconds (Settings: 0-10, default 7). A compact sidebar slides
out meanwhile. While it shows that icon, the button opens the Library on
**Downloads** (otherwise on the view you used last); that tab keeps a dot
until you've looked at it. While downloads run, a ring
around the button fills with their progress. Without the
footer it flies to Firefox's Downloads toolbar button, if that's showing.
Settings → Browsing → **Download animation** (`firefox-zen.download-cue`)
turns it off.

Firefox's own download lists (toolbar Downloads panel, Library window,
about:downloads) also tint failed downloads yellow, so the ones waiting for
Retry stand out (theme/downloads.css).

### Tab sections

Like Zen and Arc, the vertical tab list is split by a line: tab groups
(folders) sit above it, New Tab and ungrouped tabs below it. Folders are kept
first in the real tab order too, so Ctrl+Tab, keyboard navigation and dragging
follow what you see; a folder dragged below the line goes back above it.

Hovering the sidebar shows **↓ Clear** on the line: it closes every tab below
the line in the current space (Firefox asks first when closing many tabs;
Ctrl+Shift+T reopens them). Folders and pinned tabs stay.

### Unload tabs

Firefox unloads tabs by itself only when memory runs low (see
`about:unloads`). Settings → Tabs & spaces → **Unload tabs** also unloads a
tab once you haven't used it for the set minutes, the same way Firefox does:
its state is saved for session restore, and the tab keeps its place, title
and icon until you select it again. While it's on, every unloaded tab shows a
💤 on its icon's corner.

Never unloaded: the selected tab, the other half of a split view, a glance,
tabs that are loading, in picture-in-picture or using the camera, microphone
or screen sharing, pages that would ask before you leave them (unsaved
forms), and tabs in private windows. Pinned tabs and tabs playing sound stay
loaded too, unless you turn that off.

**Excluded sites** never unload. Add them in Settings (type a site or paste
an address) or from a tab's right-click menu: **Never unload ›** lists the
tab's page and its parent paths, then its domains
(`github.com/ishid4/firefox-zen/issues`, `github.com/ishid4/firefox-zen`, …,
`github.com`); click one to tick it, again to untick it. An entry covers its
subdomains and the pages under it: `google.com` keeps `mail.google.com` too,
and `github.com/ishid4` keeps `github.com/ishid4/firefox-zen`. Pasting an
address keeps its path, not the query (`?…`) or `#…`. Excluded tabs, and pinned tabs
kept loaded, are marked `undiscardable`, so Firefox's low-memory unloader
skips them as well.

While Unload tabs is on, it writes Firefox's `browser.tabs.unloadOnLowMemory`,
`browser.tabs.min_inactive_duration_before_unload` and (Windows)
`browser.low_commit_space_threshold_mb`; turning it off clears them back
to Firefox's defaults. Firefox reads the inactive duration once, at startup.

### Extension site access

Firefox only lets you limit extensions built in the newer format (Manifest
V3); older ones, like Grammarly, always run on every site they asked for.
Settings → Browsing → **Extension site access** (off by default) gives every
extension Edge's choices. Right-click its toolbar button, or its entry in the
Extensions panel, → Site access:

- **Allow only when clicked**: it runs nowhere until you click its button on
  a page; then it may run on that site until the site's last tab closes. Not
  kept after a restart.
- **Allowed on `site`**: it always runs there. Picking it on more sites builds
  a list; the Add-ons Manager shows the list (an extension's details → Site
  access → On specific sites), where you can add and remove sites.
- **Allowed on all sites**: as Firefox runs it.

A change that only takes effect on reload shows a Reload bar on the page.
Firefox's own site items are hidden while this is on.

What it limits, for an extension that isn't allowed on a site: reading and
changing the site (Firefox's own permission check), its page scripts (an
older extension's are made to check that permission too), and, while it may
run on no open tab, every request its background makes (it's offline). Its
own popup, options page and tabs still go online, so its settings and sign-in
work. Not covered: native messaging (talking to a program on the computer),
and the keyboard shortcut that opens an extension's popup doesn't count as a
click.

Nothing is written to Firefox's own extension data: it all lives in memory,
so turning the switch off puts every extension back right away, and the
choices are one pref (`firefox-zen.site-access.extensions`).

**Removing it** (once Firefox does this itself): turn the switch off, delete
`JS/firefox-zen-site-access.sys.mjs`, `.uc.js` and `.process.js`, and the
`site-access` entry in `JS/firefox-zen-settings.uc.js`.

### Performance

Settings → Performance → **Performance** adds a **Performance** tab to the
Library: what uses memory and CPU, in plain words, instead of
`about:processes` and `about:memory`. Off (the default) nothing runs. On,
Firefox is checked every 15 seconds (5, 30 or 60 in Settings) with the same
call `about:processes` makes; the last 30 minutes are kept in memory only,
and turning it off drops them. While you're away (no input for 2 minutes,
or every window minimized) it checks once a minute, and picks the pace back
up when you return. The bottom of the Overview says what the checks cost
(well under a millisecond each here).

- **Overview**: how much Firefox uses (and of the computer's memory), a bar
  of where it goes (websites, the Firefox window, extensions, graphics and
  media, other), the last 30 minutes as a chart, and **Worth a look**: a site
  that's much bigger than the rest, grew a lot in 10 minutes (often a leak;
  **Reload**), or keeps the CPU busy while none of its tabs is showing or
  playing sound (**Unload tabs**). Also the Firefox window over 1.5 GB,
  graphics over 1.5 GB and, after a scan, an extension over 150 MB, and,
  with Unload tabs off, 5 or more loaded tabs you haven't used for 30
  minutes (**Unload** them, **Turn on Unload tabs**). Tips about Firefox
  itself or graphics offer **Free memory**. Below: the biggest sites, and
  Firefox's own processes with what each one does.
- **Free memory** (Overview) does what `about:memory`'s *Minimize memory
  usage* does: every process cleans up and gives back what it doesn't need
  (pages may redraw pictures a moment later). It says how much it freed.
- **Copy report** (Overview) copies a plain-text summary for a bug report
  or a forum post: Firefox and Firefox-Zen versions, totals, sites, Firefox's
  processes, extensions (after a scan) and tips. Each site lists its
  processes and which tabs share one (with each tab's own page after a
  scan), so nothing is counted twice. It names sites, never tab
  titles or addresses; private sites stay unnamed.
- **Alerts** (Settings → Performance, on by default): a notification on the
  Library's Notifications board when a site goes over 1.5 GB (again only if
  it grows another 512 MB, or after it went back under) or when one of its
  processes leaks, at most once an hour each. A leak is judged from each
  minute's lowest memory (the lowest within ±2 minutes, kept for 3 hours):
  garbage waiting to be cleaned up makes peaks, a leak raises the low
  points. Over the newest stretch with the same tabs open (opening or
  closing one, or a page still loading, starts it over), at least 10
  minutes long, a line is fitted through them (Theil–Sen, the median of
  every pair's slope, at most 60 points): a leak climbs at 400 MB an hour
  or more, 200 MB and 15% in all, consistently (Kendall's tau 0.6 or more)
  and in both halves of the stretch, so a jump that stays doesn't count.
  A tab in use (the one you're on, or playing sound) needs twice that.
  A process with one tab names that tab. The Sites growth badge, Growth
  sort and tips use the same trend. Private sites are never
  named. An alert keeps its numbers current while it shows, goes away as
  soon as it no longer holds (the site got smaller, or its tab or site was
  closed) and, seen or not, after 15 minutes, when its numbers are old;
  Performance has the current ones. Turning alerts or Performance off, or
  restarting Firefox, clears them.
- **Sites**: one row per site, from every window, since Firefox gives each
  site its own process. Click a row for its tabs (**Show**, **Unload tabs**,
  **Reload tabs**), each with its memory and CPU. These come from the
  regular check, so they cost nothing extra: a tab alone in its process
  gets that process's numbers; tabs of a site sharing one process are
  marked *shared* and show the numbers for all of them. After a scan, the
  memory is the tab's own page alone, so a site's tabs add up to less than
  the site: its processes also need memory to run (Firefox's engine, script
  data its pages share), which the site's total counts. Sites that only show inside other pages (ads, embedded
  videos, sign-in boxes) are listed apart, with the tabs that show them.
  Find a site by its name or one of its tabs' title or address, and sort by
  memory, CPU or growth. The page you were on, the sort and the open tables
  are remembered, in every window and after a restart; the search isn't.
- **Record 10 s** (a site's row) runs Firefox's own profiler for 10 seconds,
  only in the site's own processes, then shows how much CPU time they used,
  on what (running scripts, styles and layout, drawing, page content,
  cleaning up memory, network...) and its busiest scripts, extensions
  included. **Open in Firefox Profiler** hands the recording to
  profiler.firefox.com, the way the profiler's own button does: the page
  gets it from this Firefox and nothing leaves the computer unless you
  upload it there. The site may be a little slower while it records (the
  rest of Firefox isn't recorded); it won't record while the profiler is
  already running. **Remove** drops the recording.
- **Scan** reads the memory reports `about:memory` shows, from every
  process, in a moment: each tab's own memory, what a site's memory is made
  of (scripts, page content, styles and layout, images, video and audio,
  extensions, Firefox's engine) and which extensions run there. A scan's
  numbers don't update by themselves; **Scan again** does. From the second
  scan on, a site's details also show **Since the last scan**: each part
  that changed by 5 MB or more ("Scripts +77 MB, mostly objects and data"),
  and removed elements still kept growing 5 MB or more as a likely leak.
  Only the site's processes in both scans are compared, so a reloaded or
  restarted process doesn't look like growth. The note under it says which
  tab grew most, or that new tabs were opened in between.
- Click a part of a site's bar (or its name below it) for its details, in
  plain words: Scripts splits into objects and data, compiled code, text,
  background workers, memory already freed...; Page content shows removed
  elements the page still keeps (flagged as a possible leak from 5 MB);
  Styles & layout, the CSS and computed styles; Images, the biggest pictures
  with their size and site; Extensions, each extension's scripts in the
  site; Firefox's engine, what every process needs. Scripts, content and
  styles also show which page or frame (embedded players, ads) uses them.
  On the Overview, clicking Websites or Extensions in the bar opens that page.
- Click a small trend line (a site's, or one of Firefox's processes) for a
  bigger chart in a popup: memory and CPU over the last 30 minutes with
  values on hover, now / lowest / highest / change and average CPU, and
  **Unload tabs**, **Reload tabs**, **Record 10 s** (its results show in
  the popup) and **Details** for a site. Esc, ✕ or a
  click outside closes it.
- Every chart has **Show as table**: its values with their times, newest
  first, for screen readers or exact numbers.
- **Extensions** (after a scan): each extension's own page (background,
  popups, sidebars) and what its scripts use inside the open pages, per site;
  Firefox's built-in ones folded apart. Memory an extension uses in a page is
  partly counted with the page, so those numbers are the least it uses.
- **Firefox-Zen**: **Measure** shows what Firefox-Zen takes: its scripts and
  the data only they hold, per feature (a heap snapshot of the main process,
  read in a worker), mods, its share of the window's interface (estimated
  from its elements; the open Library isn't counted) and its icons. Saving
  the snapshot pauses Firefox for a moment, longer when it uses a lot of
  memory; the snapshot file is deleted right after.

Private windows' tabs count in the totals, shown as "Private tab".

### Glance

Like Zen's Glance: Alt+click (Option+click on macOS) a link and the page grows out of it into a
floating window over the current tab, with the tab dimmed behind it. The
shortcut can be any mix of Ctrl, Alt and Shift (Control, Option and Shift on
macOS; Settings → Glance → Open with).
With Ctrl or Shift in it, Firefox's own new tab / new window for that click is
skipped; other clicks behave as usual.

- **Esc**, a click on the dimmed area, or **×** closes it (it shrinks back
  into the link).
- **Open as tab** switches to it as a normal tab next to the current one;
  **Split view** puts both in Firefox's split view.
  Nothing reloads: the glance already is a (hidden) tab.
- Drag any edge or corner of the glance to resize it; it stays centered, and
  the size is remembered (`firefox-zen.glance.width` / `.height`, in
  thousandths of the content area).
- The shortcut inside a glance navigates the glance. Switching tabs closes it.
- Works on links whose address Firefox shows at the bottom on hover (that's
  where the link comes from; no code runs inside pages).
- A plain Alt shortcut is off while `browser.altClickSave` is on (Alt+click
  saves the link instead).
- Pages that handle the click themselves (rare) keep their own behavior.

### Touches

Your own CSS for websites, like Arc's Boosts. Click the sparkle button in the
address bar (with the address bar in the sidebar: the page actions panel)
to see the page's touches.

- A site can have any number of touches, each with its own switch. The button
  is filled while one is on for the page.
- **New touch** opens the editor: a name, where it applies, its elements and
  its CSS. The page changes as you type; a new touch left empty is dropped.
- **Pick** (or right-click → **Touch up this element…**): hover the page (the
  rest of it dims) and click an element; Shift+click takes all elements like
  it, ↑ / ↓ make the pick bigger (its parent) or smaller, Esc cancels.
- The panel then changes it, live:
  - **Applies to**: only this element or all like it (matches are outlined
    on the page and counted); **Selector** to edit it by hand; **Pick
    again** to point at another element.
  - **Hide this element**.
  - **Colors** (text, background), **Text** (font, size), **Box** (max width,
    padding, corners). Empty fields show the element's current value; a
    changed one is highlighted and has a reset button. Colors take any CSS
    color typed in, or click the swatch for a color picker (shade, hue,
    opacity; arrow keys move them too) and preset colors.
  - **Change its text or add HTML** (before, after or inside it).
  - Left unchanged, the element is dropped from the touch.
- Picking skips class names a build generates (styled-components'
  `Layout-sc-1xcs6mc-0`, `esivyI`, emotion's `css-1a2b3c`, CSS modules), which
  change with the site's next update; test ids (`data-testid`,
  `data-a-target`…), ids and real class names come first.
- **Zap**: click things on the page to hide them, one after another, until
  Esc.
- While Pick or Zap is on, the page is in **Touché mode**: a spinning
  gradient frame around it (cool colors for Pick, warm for Zap) and a
  "Touché · Pick" / "Touché · Zap" badge at the top, until it ends.
- Picking adds to the touch that's open, else the page's first touch that's
  on, else a new one.
- Added HTML is cleaned: no scripts, event handlers, forms, frames, or links
  other than http(s)/mailto. New text and HTML are applied again when the
  page adds or redraws matching elements, and undone when you remove them.
- **Applies to**: the whole site and its subdomains, the wider domain
  (gist.github.com → all of github.com), the folder the page is in, or only
  this page (the query and `#…` don't count).
- Touches are added before the page is drawn, so they don't flash in, and the
  page's Content-Security-Policy doesn't block them. Single-page apps that
  change their address without loading are followed.
- They apply to the page itself, not to frames inside it.
- Kept in `chrome/.firefox-zen/touches.json` (updates leave it alone).
  Settings → Touches turns them all off.
- The Library's **Touches** tab lists every touch by site, with a switch each,
  **Open site**, **Copy link**, **Export…** and **Delete…**, plus **Import…**,
  **Try a copied link** and **Export all…**.

#### Touches gallery

Touches people published, found where they apply.

- On a site with published touches, the sparkle button has a dot and the
  panel lists them under **Shared by others**, most liked first: **Try**
  (the preview bar, as with a shared link), the ♡ count to like it, **Added**
  once you kept it, **Update** when its author published a newer version.
- **⋯ → Publish to the gallery…** in a touch publishes it in one click (after
  signing in once); the same item then offers **Update it** (your latest
  changes), **Unpublish** and **Open on GitHub**.
- Publishing and liking use a GitHub account. **Sign in with GitHub** shows a
  code; **Copy code and open GitHub** opens github.com, you paste it there,
  and you're brought back with what you were doing done. Firefox-Zen never
  sees your password; the token it gets is kept in Firefox's saved logins and
  can only touch issues in the gallery's repository.
- How it works: a published touch is an issue in
  [Firefox-Zen-Mods](https://github.com/ishid4/Firefox-Zen-Mods); its Touches
  workflow checks it and lists it within minutes, no pull request. A like is
  a 👍 on the issue. Firefox-Zen downloads the whole list at most hourly
  (`chrome/.firefox-zen/gallery.json`), so the gallery never learns which
  sites you visit. Touches from the gallery are cleaned like shared links.
- Setup, once, for whoever runs the gallery: see **Setting up the touches
  gallery** in the Firefox-Zen-Mods readme. Until `CLIENT_ID` in
  `JS/firefox-zen-touches-gallery.sys.mjs` is set, browsing and trying
  published touches work, but publishing and likes say they aren't set up.
- For forks and testing, `firefox-zen.touches.gallery-repo`,
  `.gallery-url`, `.github-api`, `.github-web` and `.github-client-id`
  override where all this goes.

#### Sharing touches

- In a touch, **⋯ → Copy share link** (or the Library's **Copy link**). The
  link opens the store's touch page
  (`https://ishid4.github.io/Firefox-Zen-Mods/touch/#1.…`); the touch is in the
  part after `#`, which browsers never send to the server.
- The page shows what the touch changes and its CSS. In Firefox-Zen it has
  **Try it**: the site opens in a new tab with the touch on, for that tab
  only, and a bar: **Keep it**, **Before / after**, **Show what it does**,
  **Discard**. The preview stays while the tab stays on the touch's pages.
  Without Firefox-Zen, the page offers the touch as a file.
- A copied link can be tried straight from the panel (**⋯ → Try a copied
  link**) or the Library.
- **Export…** saves a `.touch.json` file (Export all: one file with every
  touch); **Import…** adds the touches in such a file.
- A touch from a link or a file can't load anything from other sites: before
  it's tried or added, `url(…)`, `@import`, `image-set()`, fonts and the like
  in its CSS, and `src`/`style` loads in its HTML, are removed (Firefox's own
  CSS and HTML parsers read it, so escapes don't get past). Otherwise a touch
  could show you someone's images, or send them what you type
  (`input[value^="a"] { background: url(…) }`). The bar says how many were
  removed.

### Customize menus

With **Customize menus** on (Settings → Browsing), every right-click menu of
the window (the page's, a tab's, the toolbar's, bookmarks', the Library's…)
ends in **Customize menu…** (kept last, even under items extensions add once
the menu is open). Clicking it keeps the menu open and turns it into
its own editor, Windows 11 style, in two columns:

- **In the menu** lists the rows the menu shows. **Press and drag** a row (or
  hold it, then release where it goes) to move it, Firefox's own items
  included. Only items you moved are remembered, so the rest keep following
  Firefox.
- **Hidden**, beside it, holds what you took out. The × on a row, or a drag
  to Hidden, hides it; ↺ on a hidden row, a click on it, or a drag back into
  the menu shows it again. Hidden items stay hidden whatever Firefox does to
  them; separators left first, last or doubled hide too.
- **Add** has a chip per command: click to put it at the end, or drag it to
  its place in the menu. A separator (first), new tab or window, reopen
  closed tab, reload, duplicate, close or copy the link of the tab (in the tab
  menu, the right-clicked one), bookmark, screenshot, print, find, full
  screen, Downloads, the Library, Firefox-Zen or Firefox settings, or
  add-ons. × deletes what you added.
- **Done** applies the changes and shows the result in the same open menu.
  **Cancel**, Esc or closing the menu drops them. **Restore default** puts
  Firefox's menu back (applied with Done).
- **Show Customize menu…**, under Customize menus in Settings (on by
  default), takes the entry out of the menus when off. Your changes to the
  menus still apply; turn it on again to edit them. Turning Customize menus
  itself off puts every menu back as Firefox made it, until it's on again.
- **Restore all to default**, under Customize menus in Settings, puts every
  menu back at once and says how many are customized.

The editor shows what the menu showed where it was opened: the page menu on a
link has other items than on an image, and items changed elsewhere keep their
change until a menu that shows them is edited. Menus are told apart by their
id, so the few without one (and menus inside sidebar pages) don't get the
entry. Items are kept by id, or by label when they have none.

### Address bar in sidebar

The toolbar follows your Customize Toolbar layout: items placed **left** of the
address bar stay in the row above it; items placed **right** of it, plus
toolbar-pinned extension buttons, move into the panel opened by the Extensions
button at the end of the address bar ("All extensions" there opens Firefox's own
Extensions panel, "Manage" opens about:addons). Everything goes back into the
toolbar while customizing or when the address bar leaves the sidebar.

### Required prefs

Both must be `true` (the settings script turns them on; without the loader, set
them in `about:config`). Restart Firefox afterwards.

- `toolkit.legacyUserProfileCustomizations.stylesheets`: lets Firefox load
  `userChrome.css` and `userContent.css` at all.
- `svg.context-properties.content.enabled`: the theme's icons are SVGs that take
  Firefox's text color (`context-fill`). Firefox ignores that for icons loaded
  from the profile folder unless this pref is on, so icons render black and
  disappear in dark mode.
