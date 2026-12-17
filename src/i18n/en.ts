// 英語の辞書。これを基準の型にする。英語の文言は文頭だけ大文字にする（Obsidianの指針）。
// 件数を含む文言は { one, other } の2形を持つ。他の言語は、その言語の複数形の分類
// （Intl.PluralRules の few・many など）に合わせて形を足せる。

export const en = {
  "view.title": "Quick Drop",
  "command.open": "Open Quick Drop",
  "command.photo": "Take photo",
  "command.record": "Record audio",
  "command.create": "Create notes from the list",
  "command.paste": "Add from clipboard",

  "zone.hint": "Drop files here",
  "zone.hintMobile": "Tap + to add files",
  "zone.hintMore": "Text can be pasted too.",
  "zone.add": "Add files",
  "menu.choose": "Choose files",
  "menu.photo": "Take photo",
  "menu.record": "Record audio",
  "menu.paste": "Paste from clipboard",

  "pending.remove": "Remove",
  "pending.captured": "Saved in vault",
  "pending.link": "Link",
  "pending.text": "Text",
  "pending.existing": "Already in vault",
  "merge.label": "Combine multiple files into one note",
  "title.label": "Title",
  "title.placeholder": "File name if left empty",
  "title.mask": "Titles come from each file name",
  "tags.label": "Tags",
  "tags.placeholder": "#travel #work/meeting",
  "tags.invalid": "Invalid tags: {tags}",
  "memo.label": "Memo",
  "memo.placeholder": "Added at the top of the note",
  "button.clear": "Clear all",
  "button.create": "Create note",
  "button.settings": "Settings",
  "progress": "Creating {done}/{total}…",

  "notice.created": { one: "Created {count} note", other: "Created {count} notes" },
  "notice.partial": "Created {ok} of {total}. {failed} failed; see the list.",
  "notice.createFailed": "Could not create the note: {error}",
  "notice.leftovers": "Could not remove these files: {paths}",
  "notice.duplicates": {
    one: "Skipped {count} file that is already in the list",
    other: "Skipped {count} files that are already in the list",
  },
  "notice.folders": { one: "Skipped {count} folder", other: "Skipped {count} folders" },
  "notice.noFiles": "Nothing that can be added was dropped",
  "notice.clipboardEmpty": "The clipboard has nothing that can be added",
  "notice.clipboardFailed": "Could not read the clipboard: {error}",
  "notice.heicKept": {
    one: "{count} HEIC photo could not be converted on this device, so it is linked instead of embedded",
    other: "{count} HEIC photos could not be converted on this device, so they are linked instead of embedded",
  },
  "notice.templateMissing": "Template not found: {path}. The notes were created without it.",
  "notice.empty": "{name} is empty (0 bytes)",
  "notice.titleIgnored": "The files were not combined, so each note is named after its file",
  "notice.invalidTags": "Fix the tags to create notes",
  "notice.injectFailed": "Quick Drop could not be added to the new tab. Open it from the command or the ribbon icon.",
  "notice.saveFailed": "Could not save the file: {error}",
  "notice.recordingSaved": "Recording stopped. What was recorded has been saved.",

  "confirm.continue": "Continue",
  "confirm.cancel": "Cancel",
  "confirm.large": "These files are larger than {limit} MB and will be loaded into memory in full: {names}",
  "confirm.bulk": "This will create {count} notes.",
  "confirm.removeCaptured": "“{name}” is already saved in your vault.",
  "confirm.clearCaptured": "The list includes photos or recordings that are already saved in your vault.",
  "confirm.deleteFile": "Delete the files too",
  "confirm.keepFile": "Keep them in the vault",
  "confirm.duplicates": "These files are already in your vault: {names}",
  "confirm.useExisting": "Use the files in the vault",
  "confirm.copyAnyway": "Add copies",

  "camera.title": "Take photo",
  "camera.experimental": "Experimental",
  "camera.shoot": "Capture",
  "camera.retake": "Retake",
  "camera.use": "Use",
  "camera.starting": "Starting the camera…",
  "camera.noFrames": "This Obsidian cannot receive camera video.",
  "camera.chooseInstead": "Choose a file instead",
  "camera.denied":
    "Camera access was denied. Allow Obsidian to use the camera in your system settings (macOS: Privacy & Security › Camera; Windows: Privacy & security › Camera), then try again.",
  "camera.unavailable": "No camera is available.",

  "recorder.title": "Record audio",
  "recorder.start": "Record",
  "recorder.stop": "Stop",
  "recorder.again": "Record again",
  "recorder.use": "Use",
  "recorder.discard": "Discard this recording?",
  "recorder.discardYes": "Discard",
  "recorder.discardNo": "Back",
  "recorder.denied":
    "Microphone access was denied. Allow Obsidian to use the microphone in your system settings (macOS: Privacy & Security › Microphone; Windows: Privacy & security › Microphone; mobile: the Obsidian app settings), then try again.",
  "recorder.unavailable": "Recording is not available on this device.",

  "error.notFound": "File not found: {path}",
  "error.notFolder": "A file exists where a folder is needed: {path}",
  "error.sourceMissing": "The dropped file can no longer be read",

  "word.photo": "Photo",
  "word.video": "Video",
  "word.recording": "Recording",

  "settings.showInNewTab": "Show in new tabs",
  "settings.showInNewTabDesc": "When off, open Quick Drop only from the command or the ribbon icon.",
  "settings.createOnDrop": "Create as soon as files are dropped",
  "settings.createOnDropDesc": "Enter the title and tags first, then drop. Files that fail stay in the list.",
  "settings.mergeDefault": "Combine files by default",
  "settings.mergeDefaultDesc": "Initial state of the “Combine multiple files into one note” checkbox.",
  "settings.noteFolder": "Folder for new notes",
  "settings.noteFolderDesc": "Leave empty to follow Obsidian's “Default location for new notes”.",
  "settings.noteFolderPlaceholder": "Follow Obsidian's setting",
  "settings.autoTitle": "Automatic title format",
  "settings.autoTitleDesc": "Used when files are combined and when a name would be empty. Moment.js format.",
  "settings.created": "Write “created”",
  "settings.createdDesc": "Add the creation time to the note's properties.",
  "settings.createdFormat": "Format of “created”",
  "settings.createdFormatDesc": "Moment.js format.",
  "settings.openAfter": "Open after creating",
  "settings.openAfterDesc": "What to open in the tab after notes are created.",
  "settings.openSingle": "Open when only one note was created",
  "settings.openFirst": "Open the first note",
  "settings.openNever": "Never open",
  "settings.largeDesktop": "Large file warning on desktop (MB)",
  "settings.largeMobile": "Large file warning on mobile (MB)",
  "settings.largeDesc":
    "Ask before creating if a file is larger than this and has to be loaded into memory in full. On desktop, large files are copied directly when possible and are not asked about.",
  "settings.bulk": "Many notes warning",
  "settings.bulkDesc": "Ask before creating this many notes or more at once.",
  "settings.template": "Note template",
  "settings.templateDesc":
    "A note in your vault to use as the body of new notes. You can use {{title}}, {{content}}, {{memo}}, {{tags}}, {{source}}, {{date}}, {{time}} and {{date:YYYY-MM-DD}}. Without {{content}}, the files are added at the end. Not used for imported Markdown files.",
  "settings.templatePlaceholder": "No template",
  "settings.createdSource": "Time used for “created”",
  "settings.createdSourceDesc": "The original time uses the date a photo was taken when the photo has it, otherwise the file's modified time.",
  "settings.createdSourceNow": "When the note is created",
  "settings.createdSourceFile": "Original time of the file",
  "settings.convertHeic": "Convert HEIC photos to JPEG",
  "settings.convertHeicDesc":
    "Obsidian cannot display HEIC photos (iPhone). When this device can read them, they are saved as JPEG and embedded. The original file is not changed.",
  "settings.checkDuplicates": "Check for files already in the vault",
  "settings.checkDuplicatesDesc": "Before creating, ask whether to use a file with the same content that is already in your vault instead of adding a copy.",
} as const;

type Plural = { readonly one: string; readonly other: string };
/**
 * 他の言語の件数の文言。other は必須。one・few・many などは Intl.PluralRules の分類名で、
 * その言語に必要な分だけ持つ（ウクライナ語は one・few・many・other）。
 */
export type PluralForms = { readonly other: string } & Partial<Record<Exclude<Intl.LDMLPluralRule, "other">, string>>;
export type MessageKey = keyof typeof en;
export type PluralKey = { [K in MessageKey]: (typeof en)[K] extends Plural ? K : never }[MessageKey];
/** 他の言語の辞書の型。キーが欠けると型検査で検出される。件数の文言は1形でもよい。 */
export type Dictionary = { [K in MessageKey]: (typeof en)[K] extends Plural ? PluralForms | string : string };
