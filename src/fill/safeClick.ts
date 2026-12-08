const CLICKABLE_ROLES = new Set(["radio", "checkbox", "option", "listbox", "combobox"]);
const CLICKABLE_INPUT_TYPES = new Set(["radio", "checkbox"]);

export class UnsafeClickError extends Error {}

/**
 * The only place in this extension that clicks anything. It clicks radio
 * buttons, checkboxes, and dropdown parts, and refuses buttons, links,
 * submit inputs, and anything else.
 */
export function safeClick(element: Element): void {
  const tag = element.tagName;
  if (tag === "BUTTON" || tag === "A" || tag === "FORM") {
    throw new UnsafeClickError(`Refusing to click a <${tag.toLowerCase()}>`);
  }
  const role = element.getAttribute("role");
  if (role === "button" || role === "link" || role === "menuitem") {
    throw new UnsafeClickError(`Refusing to click role=${role}`);
  }
  if (element.closest("button, a[href], [role=button], [role=link]")) {
    throw new UnsafeClickError("Refusing to click inside a button or link");
  }
  if (tag === "INPUT") {
    const type = (element.getAttribute("type") ?? "text").toLowerCase();
    if (!CLICKABLE_INPUT_TYPES.has(type)) throw new UnsafeClickError(`Refusing to click input type=${type}`);
  } else if (!role || !CLICKABLE_ROLES.has(role)) {
    throw new UnsafeClickError(`Refusing to click <${tag.toLowerCase()}> without a radio, checkbox, or option role`);
  }
  (element as HTMLElement).click();
}
