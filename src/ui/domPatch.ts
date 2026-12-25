/**
 * The HUD refreshes many times a second. These write only when a value actually changes, so an
 * idle screen costs no layout work.
 */
export function setText(node: Node, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

export function setStyle(element: HTMLElement, property: 'display' | 'width', value: string): void {
  if (element.style[property] !== value) element.style[property] = value;
}

export function setClass(element: HTMLElement, className: string): void {
  if (element.className !== className) element.className = className;
}
