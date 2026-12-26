// 試験用のObsidian APIの模型。画面部品と取り込みを、Obsidianなしで通すためだけのもの。
// 本物の挙動の再現は目指さない（本物での確認は段階0と12.3の実機テストで行う）。

import momentLib from "moment";

// ---- DOMの拡張（Obsidianが HTMLElement に足しているもの） ----
type ElOpts = { cls?: string | string[]; text?: string; type?: string; attr?: Record<string, string | number | boolean> };
function applyOpts(el: HTMLElement, o?: ElOpts | string) {
  if (typeof o === "string") o = { cls: o };
  if (!o) return;
  if (o.cls) el.classList.add(...(Array.isArray(o.cls) ? o.cls : o.cls.split(" ").filter(Boolean)));
  if (o.text !== undefined) el.textContent = o.text;
  if (o.type) el.setAttribute("type", o.type);
  if (o.attr) for (const [k, v] of Object.entries(o.attr)) el.setAttribute(k, String(v));
}
const P = HTMLElement.prototype as unknown as Record<string, unknown>;
P.createEl = function (this: HTMLElement, tag: string, o?: ElOpts) {
  const el = this.ownerDocument.createElement(tag);
  applyOpts(el, o);
  this.appendChild(el);
  return el;
};
P.createDiv = function (this: HTMLElement, o?: ElOpts) {
  return (this as unknown as { createEl: (t: string, o?: ElOpts) => HTMLElement }).createEl("div", o);
};
P.createSpan = function (this: HTMLElement, o?: ElOpts) {
  return (this as unknown as { createEl: (t: string, o?: ElOpts) => HTMLElement }).createEl("span", o);
};
P.empty = function (this: HTMLElement) {
  while (this.firstChild) this.removeChild(this.firstChild);
};
P.addClass = function (this: HTMLElement, ...c: string[]) {
  this.classList.add(...c);
};
P.removeClass = function (this: HTMLElement, ...c: string[]) {
  this.classList.remove(...c);
};
P.toggleClass = function (this: HTMLElement, c: string, v: boolean) {
  this.classList.toggle(c, v);
};
P.setText = function (this: HTMLElement, s: string) {
  this.textContent = s;
};
P.hide = function (this: HTMLElement) {
  this.setAttribute("data-hidden", "");
};
P.show = function (this: HTMLElement) {
  this.removeAttribute("data-hidden");
};
Object.defineProperty(Node.prototype, "doc", {
  get(this: Node) {
    return this.ownerDocument ?? document;
  },
});
Object.defineProperty(Node.prototype, "win", {
  get(this: Node) {
    return (this.ownerDocument ?? document).defaultView;
  },
});
(globalThis as Record<string, unknown>).activeWindow = window;
(globalThis as Record<string, unknown>).activeDocument = document;

// ---- 記録 ----
export const notices: string[] = [];
export const modals: Modal[] = [];

export const moment = momentLib;
export function getLanguage() {
  return (globalThis as Record<string, unknown>).__lang as string ?? "ja";
}
export function normalizePath(p: string) {
  return p.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/|\/$/g, "") || "/";
}
export function setIcon(el: HTMLElement, name: string) {
  el.setAttribute("data-icon", name);
}
export const Platform = { isMobile: false, isDesktopApp: true, isMobileApp: false, isIosApp: false, isMacOS: true };

export class Notice {
  constructor(public message: string) {
    notices.push(message);
  }
}

export class Component {
  private children: Component[] = [];
  private cleanups: (() => void)[] = [];
  loaded = false;
  load() {
    this.loaded = true;
    this.onload();
  }
  onload() {}
  unload() {
    for (const c of this.children) c.unload();
    this.children = [];
    for (const f of this.cleanups) f();
    this.cleanups = [];
    this.loaded = false;
    this.onunload();
  }
  onunload() {}
  addChild<T extends Component>(c: T): T {
    this.children.push(c);
    if (this.loaded) c.load();
    return c;
  }
  removeChild<T extends Component>(c: T): T {
    this.children = this.children.filter((x) => x !== c);
    c.unload();
    return c;
  }
  registerDomEvent(el: EventTarget, type: string, fn: EventListener) {
    el.addEventListener(type, fn);
    this.cleanups.push(() => el.removeEventListener(type, fn));
  }
  registerEvent() {}
  register(f: () => void) {
    this.cleanups.push(f);
  }
}

export class Menu {
  items: { title: string; click: () => void }[] = [];
  addItem(cb: (i: unknown) => void) {
    const item = { title: "", click: () => {} };
    const api = {
      setTitle: (t: string) => ((item.title = t), api),
      setIcon: () => api,
      onClick: (f: () => void) => ((item.click = f), api),
    };
    cb(api);
    this.items.push(item);
    return this;
  }
  showAtMouseEvent() {
    (globalThis as Record<string, unknown>).__lastMenu = this;
  }
}

export class Modal {
  containerEl: HTMLElement;
  contentEl: HTMLElement;
  constructor(public app: unknown) {
    this.containerEl = document.createElement("div");
    this.contentEl = document.createElement("div");
    this.containerEl.appendChild(this.contentEl);
  }
  setTitle() {
    return this;
  }
  open() {
    document.body.appendChild(this.containerEl);
    modals.push(this);
    this.onOpen();
  }
  close() {
    this.containerEl.remove();
    this.onClose();
  }
  onOpen() {}
  onClose() {}
}

// ---- Vault ----
export class TAbstractFile {
  constructor(
    public path: string,
    public parent: TFolder | null = null,
  ) {}
  get name() {
    return this.path.split("/").pop()!;
  }
}
export class TFile extends TAbstractFile {
  data: string | ArrayBuffer = "";
  stat = { size: 0, mtime: Date.now(), ctime: Date.now() };
  get basename() {
    return this.name.replace(/\.[^.]+$/, "");
  }
  get extension() {
    const i = this.name.lastIndexOf(".");
    return i > 0 ? this.name.slice(i + 1) : "";
  }
}
export class TFolder extends TAbstractFile {
  children: TAbstractFile[] = [];
  isRoot() {
    return this.path === "/" || this.path === "";
  }
}

export class FakeApp {
  files = new Map<string, TAbstractFile>();
  trashed: string[] = [];
  root = new TFolder("/");
  attachmentFolder = "att";
  failCreateBinary: (path: string) => boolean = () => false;
  /** 最後に getAvailablePathForAttachment に渡された sourcePath（段階0の論点の記録） */
  lastAttachmentSource: (string | undefined)[] = [];

  vault = {
    getRoot: () => this.root,
    getFileByPath: (p: string) => {
      const f = this.files.get(normalizePath(p));
      return f instanceof TFile ? f : null;
    },
    getFolderByPath: (p: string) => {
      const f = this.files.get(normalizePath(p));
      return f instanceof TFolder ? f : null;
    },
    getAbstractFileByPath: (p: string) => this.files.get(normalizePath(p)) ?? null,
    createFolder: async (p: string) => this.addFolder(p),
    create: async (p: string, text: string) => this.addFile(p, text),
    createBinary: async (p: string, data: ArrayBuffer) => {
      if (this.failCreateBinary(p)) throw new Error("disk full");
      return this.addFile(p, data);
    },
    modify: async (f: TFile, text: string) => {
      f.data = text;
    },
    getAllFolders: () => [...this.files.values()].filter((f) => f instanceof TFolder),
    getFiles: () => [...this.files.values()].filter((f): f is TFile => f instanceof TFile),
    getMarkdownFiles: () => [...this.files.values()].filter((f): f is TFile => f instanceof TFile && f.extension === "md"),
    readBinary: async (f: TFile) => (typeof f.data === "string" ? new TextEncoder().encode(f.data).buffer : f.data),
    cachedRead: async (f: TFile) => (typeof f.data === "string" ? f.data : new TextDecoder().decode(f.data)),
    on: () => ({}),
    offref: () => {},
  };
  metadataCache = { getFileCache: () => null };

  fileManager = {
    getNewFileParent: () => this.root,
    getAvailablePathForAttachment: async (name: string, source?: string) => {
      this.lastAttachmentSource.push(source);
      if (!this.files.has(this.attachmentFolder)) this.addFolder(this.attachmentFolder);
      const dot = name.lastIndexOf(".");
      const [b, e] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
      let p = `${this.attachmentFolder}/${name}`;
      for (let n = 1; this.files.has(p); n++) p = `${this.attachmentFolder}/${b} ${n}${e}`;
      return p;
    },
    generateMarkdownLink: (f: TFile, _source?: string, _subpath?: string, alias?: string) =>
      alias ? `[[${f.name}|${alias}]]` : `[[${f.name}]]`,
    processFrontMatter: async (f: TFile, fn: (fm: Record<string, unknown>) => void) => {
      const fm: Record<string, unknown> = {};
      fn(fm);
      f.data = `---\n${JSON.stringify(fm)}\n---\n${f.data as string}`;
    },
    trashFile: async (f: TAbstractFile) => {
      this.remove(f.path);
      this.trashed.push(f.path);
    },
  };

  private parentOf(p: string): TFolder {
    const i = p.lastIndexOf("/");
    if (i < 0) return this.root;
    const parentPath = p.slice(0, i);
    const parent = this.files.get(parentPath);
    if (!(parent instanceof TFolder)) throw new Error(`No folder: ${parentPath}`);
    return parent;
  }
  addFolder(p: string) {
    p = normalizePath(p);
    if (this.files.has(p)) throw new Error("exists");
    const parent = this.parentOf(p);
    const f = new TFolder(p, parent);
    parent.children.push(f);
    this.files.set(p, f);
    return f;
  }
  addFile(p: string, data: string | ArrayBuffer) {
    p = normalizePath(p);
    if (this.files.has(p)) throw new Error("File already exists.");
    const parent = this.parentOf(p);
    const f = new TFile(p, parent);
    f.data = data;
    f.stat.size = typeof data === "string" ? data.length : data.byteLength;
    parent.children.push(f);
    this.files.set(p, f);
    return f;
  }
  remove(p: string) {
    const f = this.files.get(p);
    if (!f) return;
    this.files.delete(p);
    if (f.parent) f.parent.children = f.parent.children.filter((c) => c !== f);
  }
  text(p: string) {
    return (this.files.get(p) as TFile | undefined)?.data as string | undefined;
  }
}

// 型だけを使うもの
export class Plugin extends Component {}
export class ItemView extends Component {}
// ---- 設定画面（設定の行を記録するだけ） ----
/** requireApiVersion() が返す値。試験で切り替える */
export const mockApi = { atLeast113: false };
export function requireApiVersion(_version: string): boolean {
  return mockApi.atLeast113;
}
export class PluginSettingTab {
  containerEl: HTMLElement = document.createElement("div");
  refreshed = 0;
  constructor(public app: unknown, public plugin: unknown) {}
  refreshDomState() {
    this.refreshed++;
  }
}
/** 部品の操作を記録する。onChange で渡された関数は change() で呼べる */
class FakeControl {
  value: unknown;
  options: string[] = [];
  change: (v: unknown) => unknown = () => undefined;
  inputEl = document.createElement("input");
  setValue(v: unknown) { this.value = v; return this; }
  setPlaceholder() { return this; }
  setDefaultFormat() { return this; }
  addOption(v: string) { this.options.push(v); return this; }
  onChange(fn: (v: unknown) => unknown) { this.change = fn; return this; }
}
export class Setting {
  name = "";
  desc = "";
  controls: { kind: string; control: FakeControl }[] = [];
  constructor(containerEl?: HTMLElement) {
    if (containerEl) {
      ((containerEl as unknown as { __settings?: Setting[] }).__settings ??= []).push(this);
    }
  }
  setName(n: string) { this.name = n; return this; }
  setDesc(d: string) { this.desc = d; return this; }
  private add(kind: string, cb: (c: FakeControl) => unknown) {
    const control = new FakeControl();
    cb(control);
    this.controls.push({ kind, control });
    return this;
  }
  addToggle(cb: (c: FakeControl) => unknown) { return this.add("toggle", cb); }
  addText(cb: (c: FakeControl) => unknown) { return this.add("text", cb); }
  addMomentFormat(cb: (c: FakeControl) => unknown) { return this.add("moment", cb); }
  addDropdown(cb: (c: FakeControl) => unknown) { return this.add("dropdown", cb); }
}
export class FileSystemAdapter {
  getFullPath(p: string) {
    return p;
  }
}
export function getAllTags(): string[] {
  return [];
}
export class AbstractInputSuggest {
  constructor(public app: unknown, public inputEl: HTMLInputElement) {}
  close() {}
}
export type App = FakeApp;
export type WorkspaceLeaf = unknown;
export type View = unknown;
