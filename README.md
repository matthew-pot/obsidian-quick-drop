# Quick Drop

Drop files onto Obsidian's new tab — or take a photo or record audio — and they become a note with a title and tags.

![Quick Drop demo: dropping a photo onto the new tab to make a tagged note, then combining an audio file, a PDF and an image into one note](docs/quick-drop-demo.gif)

> Status: 0.1.4. Under review for the community plugin list.

## Installation

Download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/matthew-pot/obsidian-quick-drop/releases/latest) and put them in `<vault>/.obsidian/plugins/quick-drop/`. Then turn on **Quick Drop** in *Settings › Community plugins*.

## What it does

- Adds a drop zone to the **new tab**, just above Obsidian's own new tab actions, which stay as they are.
- Files you drop (or pick with **+**) go into a list first. Press **Create note** to turn them into notes.
- **One file** → one note named after the file.
- **Several files** with *Combine multiple files into one note* on → one note that embeds them all, titled with the date and time unless you type a title.
- **Several files** with it off → one note per file, each named after its file. The title field is masked to show this.
- Tags (`#travel #work/meeting`) go into the note's `tags` property. `created` is added too (can be turned off).
- Images, audio, video and PDFs are embedded; other files are linked. Markdown files are imported as notes.
- **Take photo** and **Record audio** work from the **+** menu or from commands (which you can put on the mobile toolbar). Photos and recordings are saved to your vault as soon as you press **Use**, so closing the tab never loses them.
- The gear button at the bottom left, next to **Clear all** and **Create note**, opens Quick Drop's settings.
- Attachments follow your *Files & links* settings (attachment location, wikilinks or Markdown links).

## Safety rules

- Dropped files are only read. Quick Drop never moves or deletes the originals.
- Each note and its attachments are created as one unit. If anything fails, everything that unit created is moved to the trash, and the files stay in the list with the reason.
- Only files that Quick Drop created are ever removed.

## Known limitations

- **macOS desktop camera:** Obsidian on macOS currently does not receive camera video (reported on the Obsidian forum). Quick Drop detects this and offers the file picker instead. Desktop photo capture is marked *experimental*.
- Plugins that change the attachment folder based on the **note's name** are not supported, because photos and recordings are saved before the note exists.
- Files are loaded into memory in full. You are asked before creating with very large files (default 100 MB on desktop, 50 MB on mobile).
- If another plugin replaces the new tab (for example Home tab), use the command or ribbon icon; Quick Drop then opens in its own tab.

## Languages

English, Deutsch, Español, Français, Bahasa Indonesia, Italiano, 日本語, 한국어, Português (Brasil), Русский, Türkçe, Українська, Tiếng Việt, 简体中文, 繁體中文 — following Obsidian's language setting.
Only the English and Japanese texts have been reviewed by a person. Corrections to the others are very welcome as issues or pull requests (`src/i18n/`).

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

## License

MIT © Matthew
