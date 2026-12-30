function ownFlatNodes(el: Element): Node[] {
  if (el instanceof HTMLSlotElement) {
    const assigned = el.assignedNodes();
    if (assigned.length > 0) {
      return assigned;
    }
  }
  return Array.from((el.shadowRoot ?? el).childNodes);
}

export function flatChildNodes(el: Element): Node[] {
  return ownFlatNodes(el).flatMap((node) =>
    node instanceof Element && getComputedStyle(node).display === "contents"
      ? flatChildNodes(node)
      : [node]
  );
}

export function flatChildren(el: Element): Element[] {
  return flatChildNodes(el).filter((node) => node instanceof Element);
}

export function flatDescendants(root: Element): Element[] {
  return ownFlatNodes(root).flatMap((node) =>
    node instanceof Element ? [node, ...flatDescendants(node)] : []
  );
}

export function flatParent(node: Element | Text): Element | null {
  if (node.assignedSlot) {
    return node.assignedSlot;
  }
  if (node.parentElement) {
    return node.parentElement;
  }
  return node.parentNode instanceof ShadowRoot ? node.parentNode.host : null;
}

export function layoutParent(el: Element): Element | null {
  let parent = flatParent(el);
  while (parent && getComputedStyle(parent).display === "contents") {
    parent = flatParent(parent);
  }
  return parent;
}

function isLightTree(el: Element): boolean {
  const nodes = flatChildNodes(el);
  return nodes.length === el.childNodes.length && nodes.every((node, i) => node === el.childNodes[i]);
}

export function contentRects(el: Element): DOMRect[] {
  const range = document.createRange();
  if (isLightTree(el)) {
    range.selectNodeContents(el);
    return Array.from(range.getClientRects());
  }
  return flatChildNodes(el).flatMap((node) => {
    if (node.nodeType === Node.COMMENT_NODE) {
      return [];
    }
    range.selectNode(node);
    return Array.from(range.getClientRects());
  });
}

export function contentRect(el: Element): DOMRect {
  if (isLightTree(el)) {
    const range = document.createRange();
    range.selectNodeContents(el);
    return range.getBoundingClientRect();
  }
  const rects = contentRects(el).filter((rect) => rect.width > 0 || rect.height > 0);
  if (rects.length === 0) {
    return new DOMRect();
  }
  const left = Math.min(...rects.map((rect) => rect.left));
  const top = Math.min(...rects.map((rect) => rect.top));
  const right = Math.max(...rects.map((rect) => rect.right));
  const bottom = Math.max(...rects.map((rect) => rect.bottom));
  return new DOMRect(left, top, right - left, bottom - top);
}
