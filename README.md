<div align="center">

# Firefox-Zen

Zen / Arc-style browsing for regular Firefox: vertical tabs with Spaces,
a floating address bar, Glance previews and a built-in Library.

<a href="https://github.com/ishid4/Firefox-Zen/stargazers"><img src="https://img.shields.io/github/stars/ishid4/Firefox-Zen?style=social" alt="Stars"></a>
<a href="https://github.com/ishid4/Firefox-Zen/releases"><img src="https://img.shields.io/github/v/tag/ishid4/Firefox-Zen?label=version&color=8a63d2" alt="Version"></a>
<a href="https://github.com/ishid4/Firefox-Zen/commits/main"><img src="https://img.shields.io/github/last-commit/ishid4/Firefox-Zen/main" alt="Last commit"></a>

<br><br>

<img src="docs/screenshots/hero.png" width="100%" alt="Firefox-Zen with Spaces in the sidebar">

<img src="docs/screenshots/spaces.png" width="49.5%" alt="Spaces"> <img src="docs/screenshots/library.png" width="49.5%" alt="Library">

<img src="docs/screenshots/address-bar.png" width="49.5%" alt="Floating address bar"> <img src="docs/screenshots/glance.png" width="49.5%" alt="Glance">

<sub>Spaces · Library · Floating address bar · Glance</sub>

</div>

## Features

- **Spaces**: separate sets of tabs, switched from a footer under the sidebar.
- **Private spaces**: password-protected spaces, encrypted on disk.
- **Library**: every space, history and downloads in one panel; drag tabs between spaces. Downloads can retry by themselves after network errors and be checked on VirusTotal, which can mark flagged files in their name. A Notifications board collects updates and VirusTotal detections.
- **Floating address bar**: Ctrl+T opens a centered command bar instead of a New Tab page.
- **Glance**: Alt+click a link to preview it in a floating window.
- **Touches**: restyle any website: pick an element and change it, zap clutter away, or write CSS. Several per site, each with its own switch. Share one by link: others try it in one click, then keep it.
- **Tab sections**: folders above a line, new tabs below it, one click to clear them.
- **Unload tabs**: tabs you haven't used for a set time unload by themselves, with Firefox's own unloading; also sets Firefox's low-memory unloader. Excluded sites stay loaded.
- **Performance**: see what uses memory and CPU, by site, extension and Firefox-Zen itself, with a heads-up when a site is big, keeps growing or keeps the CPU busy, Free memory, and a 10-second recording of a slow site. Off by default.
- **Extension site access**: like Edge, let an extension run only when you click it, on sites you pick, or everywhere, also older extensions Firefox's own controls skip. While it may run on no open tab, it can't go online. Off by default.
- **Compact mode**: hide the toolbar and sidebar until hovered.
- **Mods**: add or change features without editing the theme.
- **First-run setup**: full-window slides to import from other browsers and pick a layout, colors, spaces and extras. Settings has Run setup again.

## Install

Close Firefox first, then open your system below. Running the install command
again updates Firefox-Zen.

<details>
<summary><b>Windows</b></summary>

**Easy way:** open PowerShell and run

```powershell
irm https://raw.githubusercontent.com/ishid4/Firefox-Zen/main/install.ps1 | iex
```

It asks which profile to use (if you have several), backs up an existing
`chrome` folder, and asks for admin once to copy the loader into the Firefox
folder.

Then start Firefox and click **Restart now** when Firefox-Zen asks (first start only).

**Manual way:**

1. Download the [ZIP](https://github.com/ishid4/Firefox-Zen/archive/refs/heads/main.zip)
   and extract it.
2. Open your profile folder (`about:support` → **Profile Folder** → **Open Folder**)
   and create a `chrome` folder in it.
3. Copy everything from the extracted `Firefox-Zen-main` folder into `chrome`.
4. Copy the contents of `chrome\program` into `C:\Program Files\Mozilla Firefox`
   (needs admin), so you get `config.js` and `defaults\pref\config-prefs.js` there.
5. Start Firefox, open `about:support` and click **Clear startup cache…**.
   Firefox-Zen then shows a **Restart now** banner: click it.

</details>

<details>
<summary><b>macOS</b></summary>

**Easy way:** open Terminal and run

```bash
curl -fsSL https://raw.githubusercontent.com/ishid4/Firefox-Zen/main/install.sh | bash
```

If copying into Firefox fails, allow Terminal under System Settings →
Privacy & Security → **App Management** and run it again.

Then start Firefox and click **Restart now** when Firefox-Zen asks (first start only).

**Manual way:**

1. Download the [ZIP](https://github.com/ishid4/Firefox-Zen/archive/refs/heads/main.zip)
   and extract it.
2. Open your profile folder (`about:support` → **Profile Folder** → **Show in Finder**)
   and create a `chrome` folder in it.
3. Copy everything from the extracted `Firefox-Zen-main` folder into `chrome`.
4. Right-click Firefox in Applications → **Show Package Contents**, and copy the
   contents of `chrome/program` into `Contents/Resources`.
5. Start Firefox, open `about:support` and click **Clear startup cache…**.
   Firefox-Zen then shows a **Restart now** banner: click it.

</details>

<details>
<summary><b>Linux</b></summary>

**Easy way:** open a terminal and run

```bash
curl -fsSL https://raw.githubusercontent.com/ishid4/Firefox-Zen/main/install.sh | bash
```

It uses `sudo` when the Firefox folder needs it. Snap and Flatpak Firefox
can't load the loader; use Mozilla's `.deb` or `.tar.bz2` build.

Then start Firefox and click **Restart now** when Firefox-Zen asks (first start only).

**Manual way:**

1. Download the [ZIP](https://github.com/ishid4/Firefox-Zen/archive/refs/heads/main.zip)
   and extract it.
2. Open your profile folder (`about:support` → **Profile Folder** → **Open Directory**)
   and create a `chrome` folder in it.
3. Copy everything from the extracted `Firefox-Zen-main` folder into `chrome`.
4. Copy the contents of `chrome/program` into the Firefox install folder (the
   one with `application.ini`, often `/usr/lib/firefox` or `/opt/firefox`):

   ```bash
   sudo cp -r chrome/program/. /usr/lib/firefox/
   ```
5. Start Firefox, open `about:support` and click **Clear startup cache…**.
   Firefox-Zen then shows a **Restart now** banner: click it.

</details>

## Usage

- Click the **Firefox-Zen** toolbar button to open **Settings**. Each feature
  has a switch and a preview; turn on what you want (Spaces, address bar in
  sidebar, …), and pick a sidebar layout (Full, Icons, Auto-hide, …) in one click.
- Once Spaces is on, use the bar under the tabs to switch spaces and **+** to
  create spaces, folders or private spaces. Right-click a space for more.
- Its first button opens the **Library** (spaces, history, downloads, notifications, mods, settings, about).
- Firefox-Zen checks GitHub for a new version when Firefox starts and every 6 hours
  after (turn off **Check at startup** on the About tab to check by hand). When there
  is one, a bubble above the Library button says so and the update lands on the
  Library's **Notifications** board: click it, then **Update** on the **About** tab.
  Files you edited are never replaced without asking.

| Windows / Linux | macOS | Does |
| --- | --- | --- |
| Ctrl+T | Cmd+T | Open the floating address bar |
| Alt+click a link | Option+click a link | Open it in Glance |
| Esc | Esc | Close Glance / the Library |
| Ctrl+Alt+P | Ctrl+Option+P | Show or hide private spaces |

Something broke? Set `firefox-zen.mods.safe-mode` to `true` in `about:config`
and restart to load no mods.

Every feature, pref and the mod format are documented in
[readme_extra.md](readme_extra.md).

Uses [fx-autoconfig](https://github.com/MrOtherGuy/fx-autoconfig) (MPL-2.0).
