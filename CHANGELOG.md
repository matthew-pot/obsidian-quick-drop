# Changelog

All notable changes to Quick Drop. Versions follow the release tags on GitHub.

## 0.3.1 — 2026-12-26
- Changed: on iPhone and iPad, the Enter that confirms a Japanese (or other) conversion in the title or tag field is recognized without the deprecated `keyCode`. It still does not create a note; the next Enter does.
- Updated for the type definitions of Obsidian 1.16. Nothing else changes in how Quick Drop works.

## 0.3.0 — 2026-12-17

### Added
- **Notes without files**: with nothing in the list, a title or a memo is enough to create a note. Press **Create note**, press Enter in the title or tag field, or use the command *Create notes from the list*. With only a memo, the note is titled from its first line. Tags alone do not create a note.
- If the note template has no `{{memo}}`, the memo of a note without files goes where `{{content}}` is (or at the end), so it is never lost.

## 0.2.2 — 2026-12-15
- Fixed: the two “Uses document.createElement instead of Obsidian's createEl helpers” warnings in the HEIC to JPEG conversion. Nothing changes in how Quick Drop works.

## 0.2.1 — 2026-12-15

### Changed
- The hint under the drop area is now just “Text can be pasted too.” on both desktop and mobile. It no longer mentions folders, which can't be added on mobile.

## 0.2.0 — 2026-12-12

### Added
- **Paste**: paste images, files, links and text into Quick Drop (⌘V / Ctrl+V while its tab is active), or use **+ › Paste from clipboard** or the command *Add from clipboard*. Pasted screenshots are named *Pasted image YYYYMMDDHHmmss*.
- **Links and text**: links and text dragged from a browser or another app can be dropped. Each becomes part of the note's body; a single one is titled from the link or the first line.
- **Folders**: dropping a folder adds the files inside it, including subfolders (hidden files are skipped, up to 1,000 files at a time).
- **Memo** field: text that goes at the top of the note (after the properties for imported Markdown files).
- **Note template** setting: a note in the vault used as the body of new notes, with `{{title}}`, `{{content}}`, `{{memo}}`, `{{tags}}`, `{{source}}`, `{{date}}`, `{{time}}` and `{{date:FORMAT}}`. Other `{{…}}` and Templater syntax are left as they are.
- **Time used for “created”** setting: the time the note is created, or the original time of the file (the date a JPEG photo was taken, otherwise the file's modified time).
- **Convert HEIC photos to JPEG** setting (on by default): when the device can read HEIC (iPhone, iPad, Mac with WebKit), the photo is saved as JPEG and embedded. Otherwise it is linked as before.
- **Check for files already in the vault** setting (on by default): before creating, files whose content is already in the vault can be used as they are instead of being copied again.
- Importing a Markdown file on desktop also imports the images and other files it refers to with relative paths, and rewrites the links.
- Tag suggestions in the tag field: recently used tags first, then the tags in your vault.
- Commands *Create notes from the list* and *Add from clipboard*.
- Screen reader announcements for progress, tag errors and the result of creating notes.

### Changed
- The list of files, the title, tags and memo are kept by the plugin instead of by the tab. Opening a note in the new tab, closing it or switching tabs no longer clears them, and every Quick Drop tab shows the same list.
- Photos and recordings in the list are remembered across restarts of Obsidian (only those still in the vault). Renaming or deleting them in the vault updates the list.
- On desktop, files of 16 MB or more are copied straight into the vault instead of being loaded into memory, and are not asked about as large files.
- Notes are always created before their attachments, so attachment locations that depend on the note's folder are right. If anything fails, the empty note is removed with the rest, as before.
- *Only files can be dropped here* is now *Nothing that can be added was dropped*.

### Development
- GitHub Actions: CI (typecheck, lint, guideline checks, tests, build) on every push and pull request, and a release workflow that checks the tag against `manifest.json`, `package.json` and `versions.json` and creates a draft release with the three files.
- `versions.json` now lists every release.
- An issue template for translation corrections.

## 0.1.4 — 2026-12-02
- Fixed: the nine “Promise-returning function provided to property where a void return was expected” warnings in the settings tab.
- Changed: if saving the settings fails, the error is now written to the developer console instead of going unhandled.

## 0.1.3 — 2026-12-02
- Added: a gear button at the bottom left of the panel that opens Quick Drop's settings.

## 0.1.2 — 2026-12-01
- Added: Bahasa Indonesia, Русский, Türkçe, Українська and Tiếng Việt, for 15 languages in all.
- Changed: messages with a count use every plural form a language needs.
- Fixed: the tag field's example no longer contains a year, which Obsidian does not accept as a tag.

## 0.1.1 — 2026-11-30
- Changed: settings are defined through Obsidian's declarative settings API, so on Obsidian 1.13.0 and later they appear in the settings search.
- Changed: code tidied up for the community review checks; file names also have C1 control characters replaced with “-”.
- Changed: the drop zone's accent colors are applied through `@supports`.

## 0.1.0 — 2026-11-29
- First release.
