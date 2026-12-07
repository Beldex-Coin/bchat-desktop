/**
 * Inline code typed with a format changed part way (`ab`_`cd`_ - the code goes on in italic) is
 * sent and shown as code pieces side by side. Each piece is its own chip with its own padding and
 * line, which reads as a space between them: pieces with nothing between them (the hidden format
 * marks and invisible joiners don't count) are marked so they show as one chip.
 */
const INVISIBLE = /[​⁠﻿]/g;

const isHiddenMark = (node: Node | null) => {
  const el = node instanceof Element ? node : node?.parentElement;
  return !!el && /font-size:\s*0/.test(el.getAttribute('style') || '');
};

const touching = (a: HTMLElement, b: HTMLElement): boolean => {
  if (a.contains(b) || b.contains(a)) {
    return false;
  }
  const range = document.createRange();
  range.setStartAfter(a);
  range.setEndBefore(b);
  if (range.collapsed) {
    return true;
  }
  const between = range.cloneContents();
  if (between.querySelector('br, img, code, p, li, div')) {
    return false;
  }
  const walker = document.createTreeWalker(between, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    if (!isHiddenMark(node) && (node.textContent || '').replace(INVISIBLE, '') !== '') {
      return false;
    }
    node = walker.nextNode();
  }
  return true;
};

export const joinAdjacentInlineCode = (root: HTMLElement | null, selector: string) => {
  if (!root) {
    return;
  }
  const codes = Array.from(root.querySelectorAll<HTMLElement>(selector));
  const joinsNext = codes.map((code, i) => i < codes.length - 1 && touching(code, codes[i + 1]));
  codes.forEach((code, i) => {
    code.classList.toggle('inline-code--join-next', joinsNext[i]);
    code.classList.toggle('inline-code--join-prev', i > 0 && joinsNext[i - 1]);
  });
};
