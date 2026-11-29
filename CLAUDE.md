# Firefox-Zen

## Release notes

Each release's `notes` in `version.json` (`history[]`) is what users read in
About and in the update notification. Write them in the most human-readable
way, as the user sees the change.

- **Every release:** a bullet list, one change per bullet, one short line
  each, starting with a past-tense verb.
- **Important release** (a big new feature, a changed behavior, or something
  the user has to do): 1–2 short sentences first saying what it is, then the
  bullets.
- **Plain words:** no file names, prefs or functions. Say where a new option
  is (e.g. "Settings → Tabs & spaces") only when it helps; no long
  explanations or asides in parentheses.
- **Format:** intro sentences (if any) on their own lines, then one line per
  bullet starting with `- `, lines separated by `\n`. About shows `- ` lines
  as a bullet list and the update notification as • lines.

A small release:

```json
"notes": "- Added a Show 💤 switch to Unload tabs.\n- Fixed pinned tab icons not centered."
```

An important one:

```json
"notes": "New installs now start with a short setup for layout, colors and spaces.\n- Added first-run setup, also in Settings → Run setup again.\n- Fixed pinned tab icons not centered."
```

How to cut a release (version numbers, tags): see `readme_extra.md`, Updates.
