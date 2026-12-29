/**
 * An address being typed in the message box ("www.beldex.io", "https://...") shows green and
 * underlined at once, before the space that turns it into a link chip (see $autoLinkTypedAddress).
 * Only the look, drawn with a CSS highlight over the text (::highlight(bchat-typed-address) in
 * _theme_rules.scss): the editor's text and what is sent are not changed.
 */
const HIGHLIGHT_NAME = 'bchat-typed-address';
const ADDRESS = /(?:https?:\/\/|www\.)[^\s\u200B\u2060]+/gi;
const TRAILING_PUNCTUATION = /[.,!?;:'")\]]+$/;
const isCompleteAddress = (text: string) =>
  /^https?:\/\/[^\s]+$/i.test(text) || /^www\.[^.\s]+\.[^\s]+$/i.test(text);

export const highlightTypedAddresses = (root: HTMLElement | null) => {
  const registry = (window as any).CSS?.highlights;
  const HighlightType = (window as any).Highlight;
  if (!registry || !HighlightType) {
    return;
  }
  const highlight = new HighlightType();
  if (root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      const parent = node.parentElement;
      // not in code, not a link chip / link (already one), not a hidden format mark
      const skip =
        !parent ||
        parent.closest('code, pre') ||
        /--bchat-link|font-size:\s*0/.test(parent.getAttribute('style') || '');
      if (!skip) {
        const text = node.textContent || '';
        ADDRESS.lastIndex = 0;
        let match = ADDRESS.exec(text);
        while (match) {
          const before = match.index === 0 ? '' : text[match.index - 1];
          const address = match[0].replace(TRAILING_PUNCTUATION, '');
          if ((!before || /[\s\u200B\u2060]/.test(before)) && isCompleteAddress(address)) {
            const range = document.createRange();
            range.setStart(node, match.index);
            range.setEnd(node, match.index + address.length);
            highlight.add(range);
          }
          match = ADDRESS.exec(text);
        }
      }
      node = walker.nextNode();
    }
  }
  registry.set(HIGHLIGHT_NAME, highlight);
};
