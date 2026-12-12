export function $<T extends HTMLElement = HTMLElement>(selector: string) {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error("Missing UI element " + selector);
  return node;
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = text;
  return node;
}

export function button(label: string, fn: () => void, cls = "") {
  const b = el("button", cls, label);
  b.onclick = fn;
  return b;
}
