/** 轻量 DOM 桩：供无 jsdom 环境下的 UI 入口与控件测试使用。 */

export interface StubNode {
  tagName: string;
  id: string;
  className: string;
  textContent: string;
  children: StubNode[];
  parentElement: StubNode | null;
  dataset: Record<string, string>;
  value: string;
  type: string;
  placeholder: string;
  disabled: boolean;
  classList: {
    toggle: (name: string, force?: boolean) => void;
    add: (name: string) => void;
    remove: (name: string) => void;
    contains: (name: string) => boolean;
  };
  style: { [k: string]: unknown; setProperty: (k: string, v: string) => void };
  attributes: Record<string, string>;
  listeners: Record<string, Array<(e: unknown) => void>>;
  append: (...nodes: StubNode[]) => void;
  appendChild: (node: StubNode) => void;
  remove: () => void;
  setAttribute: (k: string, v: string) => void;
  addEventListener: (t: string, fn: (e: unknown) => void) => void;
  click: () => void;
  querySelectorAll: (sel: string) => StubNode[];
  querySelector: (sel: string) => StubNode | null;
}

function makeNode(tagName: string): StubNode {
  const node: StubNode = {
    tagName: tagName.toUpperCase(),
    id: '',
    className: '',
    textContent: '',
    children: [],
    parentElement: null,
    dataset: {},
    value: '',
    type: '',
    placeholder: '',
    disabled: false,
    classList: {
      toggle(name, force) {
        const has = node.className.split(/\s+/).includes(name);
        const on = force ?? !has;
        if (on && !has) node.className = node.className ? `${node.className} ${name}` : name;
        if (!on && has) node.className = node.className.split(/\s+/).filter((c) => c !== name).join(' ');
      },
      add(name) { this.toggle(name, true); },
      remove(name) { this.toggle(name, false); },
      contains(name) { return node.className.split(/\s+/).includes(name); },
    },
    style: { setProperty(k, v) { (this as Record<string, unknown>)[k] = v; } },
    attributes: {},
    listeners: {},
    append(...nodes) { for (const n of nodes) this.appendChild(n); },
    appendChild(n) { n.parentElement = this; this.children.push(n); },
    remove() {
      if (!this.parentElement) return;
      const i = this.parentElement.children.indexOf(this);
      if (i >= 0) this.parentElement.children.splice(i, 1);
      this.parentElement = null;
    },
    setAttribute(k, v) { this.attributes[k] = v; if (k === 'id') this.id = v; },
    addEventListener(t, fn) { (this.listeners[t] ??= []).push(fn); },
    click() { for (const fn of this.listeners.click ?? []) fn({ target: this }); },
    querySelectorAll(sel) {
      const cls = sel.startsWith('.') ? sel.slice(1) : '';
      const out: StubNode[] = [];
      const walk = (n: StubNode): void => {
        for (const c of n.children) {
          if ((cls && c.className.split(/\s+/).includes(cls)) || (sel === 'button' && c.tagName === 'BUTTON')) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; },
  };
  return node;
}

export function installDomStub(): { document: unknown; body: StubNode; byId: (id: string) => StubNode | null } {
  const body = makeNode('body');
  const byId = (id: string): StubNode | null => {
    const find = (n: StubNode): StubNode | null => {
      if (n.id === id) return n;
      for (const c of n.children) { const r = find(c); if (r) return r; }
      return null;
    };
    return find(body);
  };
  const doc = {
    body,
    createElement: (tag: string) => makeNode(tag),
    getElementById: byId,
    querySelector: (sel: string) => body.querySelector(sel),
    querySelectorAll: (sel: string) => body.querySelectorAll(sel),
    addEventListener: () => undefined,
  };
  (globalThis as unknown as Record<string, unknown>).document = doc;
  return { document: doc, body, byId };
}
