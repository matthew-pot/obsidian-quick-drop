# Quick Drop

Drop files onto Obsidian's new tab — or paste, take a photo or record audio — and they become a note with a title, tags and a memo.

![Quick Drop demo: dropping a photo onto the new tab to make a tagged note, then combining an audio file, a PDF and an image into one note](docs/quick-drop-demo.gif)

> Status: 0.3.0, listed in the community plugins. See [CHANGELOG.md](CHANGELOG.md) for what has changed.

## Installation

Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/matthew-pot/obsidian-quick-drop/releases/latest) and put them in `<vault>/.obsidian/plugins/quick-drop/`. Then turn on **Quick Drop** in *Settings › Community plugins*.

## What it does

- Adds a drop zone to the **new tab**, just above Obsidian's own new tab actions, which stay as they are.
- Files you drop (or pick with **+**) go into a list first. Press **Create note** to turn them into notes.
- **Folders** dropped there add the files inside them. **Links and text** dragged from a browser or another app can be dropped too, and become part of the note's body.
- **Paste** (⌘V / Ctrl+V) images, files, links or text while Quick Drop's tab is active, or use **+ › Paste from clipboard**.
- The list, title, tags and memo stay when you open a note in the tab or switch tabs. Photos and recordings in the list are remembered even after Obsidian restarts.
- **No files** → a title or a memo is enough to create a note. With only a memo, the note is titled from its first line.
- **One file** → one note named after the file.
- **Several files** with *Combine multiple files into one note* on → one note that embeds them all, titled with the date and time unless you type a title.
- **Several files** with it off → one note per file, each named after its file. The title field is masked to show this.
- Tags (`#travel #work/meeting`) go into the note's `tags` property, with suggestions from your recent tags and your vault. `created` is added too (can be turned off, and can use the original time of the file, such as when a photo was taken).
- The **memo** goes at the top of the note.
- A **note template** can be set: `{{title}}`, `{{content}}`, `{{memo}}`, `{{tags}}`, `{{source}}`, `{{date}}`, `{{time}}` and `{{date:FORMAT}}` are filled in.
- Images, audio, video and PDFs are embedded; other files are linked. HEIC photos are converted to JPEG when the device can read them. Markdown files are imported as notes; on desktop, the images they refer to with relative paths are imported too.
- Files whose content is already in your vault can be used as they are instead of being copied again (asked before creating).
- **Take photo**, **Record audio**, **Add from clipboard** and **Create notes from the list** are also commands (which you can put on the mobile toolbar or give hotkeys).
- **Take photo** and **Record audio** work from the **+** menu too. Photos and recordings are saved to your vault as soon as you press **Use**, so closing the tab never loses them.
- The gear button at the bottom left, next to **Clear all** and **Create note**, opens Quick Drop's settings.
- Attachments follow your *Files & links* settings (attachment location, wikilinks or Markdown links).

## Safety rules

- Dropped files are only read. Quick Drop never moves or deletes the originals.
- Each note and its attachments are created as one unit. If anything fails, everything that unit created is moved to the trash, and the files stay in the list with the reason.
- Only files that Quick Drop created are ever removed.
- On desktop, files of 16 MB or more are copied into the vault with the file system instead of being loaded into memory. This is the only place Quick Drop writes to the vault without Obsidian's Vault API; the copy is used only after Obsidian has picked it up, and is removed again if it does not.

## Known limitations

- **macOS desktop camera:** Obsidian on macOS currently does not receive camera video (reported on the Obsidian forum). Quick Drop detects this and offers the file picker instead. Desktop photo capture is marked *experimental*.
- Plugins that change the attachment folder based on the **note's name** are not supported, because photos and recordings are saved before the note exists.
- On mobile (and on desktop when a file cannot be copied directly), files are loaded into memory in full. You are asked before creating with very large files (default 100 MB on desktop, 50 MB on mobile).
- Files dropped from outside the vault stay in the list only while Obsidian is running. Photos and recordings, which are already in the vault, are remembered across restarts.
- HEIC photos cannot be converted on Windows, Linux or Android (their engine cannot read HEIC); they are linked instead.
- Images referred to by an imported Markdown file are only imported on desktop.
- If another plugin replaces the new tab (for example Home tab), use the command or ribbon icon; Quick Drop then opens in its own tab.

## Languages

English, Deutsch, Español, Français, Bahasa Indonesia, Italiano, 日本語, 한국어, Português (Brasil), Русский, Türkçe, Українська, Tiếng Việt, 简体中文, 繁體中文 — following Obsidian's language setting.
Only the English and Japanese texts have been reviewed by a person. Corrections to the others are very welcome as [issues](../../issues/new?template=translation.md) or pull requests (`src/i18n/`).

## Development

```sh
npm install
npm test            # unit, integration and UI smoke tests (no Obsidian needed)
npm run typecheck
npm run lint        # ESLint with eslint-plugin-obsidianmd (the rules of the community review)
npm run lint:rules  # plugin guideline checks (no innerHTML, no el.style, …)
node esbuild.config.mjs once   # development build (adds a diagnostics command for testing on devices)
npm run build       # production build
```

Copy the built `main.js`, `manifest.json` and `styles.css` into `<vault>/.obsidian/plugins/quick-drop/`.

CI runs all of the checks above on every push and pull request. To release, bump the version in `manifest.json`, `package.json` and `versions.json`, then push a tag with the same version (for example `0.2.0`): the release workflow checks that they match, builds, and creates a draft release to review and publish.

## License

MIT © Matthew
