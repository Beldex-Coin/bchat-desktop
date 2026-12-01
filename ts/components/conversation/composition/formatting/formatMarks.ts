import { $createTextNode, $isTextNode, LexicalNode, TextFormatType, TextNode } from 'lexical';

// Links typed with the formatting toolbar (Figma 5773:7369 "Add link"): a token text node (it moves,
// deletes and keeps its formats as one piece) that carries its address in a CSS custom property of its
// style. It is sent as markdown, [text](https://address), which the chat renders as a link.
const LINK_PROPERTY = '--bchat-link';

/** Holds the caret inside an empty bold / italic / ... run until a letter is typed; never sent. */
export const ZERO_WIDTH_SPACE = '\u200B';

export const stripZeroWidth = (text: string) => text.replace(/\u200B/g, '');

export const $isLinkTextNode = (node: LexicalNode | null | undefined): boolean =>
  $isTextNode(node) && (node.getStyle() || '').includes(`${LINK_PROPERTY}:`);

export const getLinkUrl = (node: TextNode): string => {
  const match = (node.getStyle() || '').match(new RegExp(`${LINK_PROPERTY}:\\s*([^;]+)`));
  if (!match) {
    return '';
  }
  try {
    return decodeURIComponent(match[1].trim());
  } catch (e) {
    return match[1].trim();
  }
};

/** A hidden markdown marker (`*`, `_`, `~`, a backtick...) around formatted text - not a link token. */
export const isHiddenMarker = (node: LexicalNode | null | undefined): node is TextNode =>
  $isTextNode(node) &&
  node.isToken() &&
  !$isLinkTextNode(node) &&
  /^[*_~`]+$/.test(node.getTextContent());

/** A hidden markdown marker around formatted text (shown at zero size). */
export const $createHiddenMarker = (marker: string): TextNode =>
  $createTextNode(marker)
    .setMode('token')
    .setStyle('font-size: 0;');

const LINK_MARKERS: Array<[TextFormatType, string]> = [
  ['bold', '*'],
  ['italic', '_'],
  ['strikethrough', '~'],
];

/** The markdown a link node is sent as, with its bold / italic / strike: *[text](https://address)* */
export const serializeFormattedLink = (node: TextNode) => {
  const marks = LINK_MARKERS.filter(([format]) => node.hasFormat(format)).map(([, mark]) => mark);
  return `${marks.join('')}${serializeLinkTextNode(node)}${[...marks].reverse().join('')}`;
};

/** "bchat.link/x" -> "https://bchat.link/x"; an address with its own scheme is kept as it is. */
export const normalizeLinkUrl = (url: string) => {
  const trimmed = url.trim();
  if (!trimmed) {
    return '';
  }
  return /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
};

/** "https://chatgpt.com/c/x" -> "chatgpt.com/c/x": how a link added without its own text reads. */
export const linkAddressLabel = (url: string) => url.replace(/^https?:\/\//i, '').replace(/\/$/, '');

const LINK_CHIP_PROPERTY = '--bchat-link-chip';

/**
 * A link token. One whose text is its own address (pasted, or added without text) shows as a chip
 * with the link icon, like Slack - the address cut short with "...".
 */
export const $createLinkTextNode = (text: string, url: string): TextNode => {
  const isAddress = !text.trim() || text === url || normalizeLinkUrl(text) === url;
  return $createTextNode(isAddress ? linkAddressLabel(url) : text)
    .setMode('token')
    .setStyle(
      isAddress
        ? `${LINK_PROPERTY}: ${encodeURIComponent(url)}; ${LINK_CHIP_PROPERTY}: 1;`
        : `${LINK_PROPERTY}: ${encodeURIComponent(url)}; color: var(--composer-link); text-decoration: underline;`
    );
};

/** A whole pasted address ("https://...", "www...."), nothing else around it. */
export const isPastedAddress = (text: string) => /^(https?:\/\/|www\.)[^\s]+$/i.test(text.trim());

/** The markdown a link node is sent as. */
export const serializeLinkTextNode = (node: TextNode) => {
  const text = stripZeroWidth(node.getTextContent()).trim();
  const url = getLinkUrl(node);
  // a link added without its own text (the address is its text) goes as the address alone
  if (!text || text === url || normalizeLinkUrl(text) === url || linkAddressLabel(url) === text) {
    return url;
  }
  return `[${text}](${url})`;
};
