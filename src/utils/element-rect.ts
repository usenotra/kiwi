export function elementRect(el: Element, style: CSSStyleDeclaration): DOMRect {
  const rect = el.getBoundingClientRect();
  if (style.display !== "table-cell" || style.borderCollapse !== "collapse") {
    return rect;
  }
  const left = (Number.parseFloat(style.borderLeftWidth) || 0) / 2;
  const top = (Number.parseFloat(style.borderTopWidth) || 0) / 2;
  const right = (Number.parseFloat(style.borderRightWidth) || 0) / 2;
  const bottom = (Number.parseFloat(style.borderBottomWidth) || 0) / 2;
  return new DOMRect(
    rect.left - left,
    rect.top - top,
    rect.width + left + right,
    rect.height + top + bottom
  );
}
