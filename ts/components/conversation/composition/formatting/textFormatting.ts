import {
  $createLineBreakNode,
  $createParagraphNode,
  $createRangeSelection,
  $createTextNode,
  $getSelection,
  $isElementNode,
  $isLineBreakNode,
  $isParagraphNode,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
  createCommand,
  ElementNode,
  LexicalCommand,
  LexicalEditor,
  LexicalNode,
  PointType,
  RangeSelection,
  TextFormatType,
  TextNode,
} from 'lexical';
import { $setBlocksType } from '@lexical/selection';
import { $createQuoteNode, $isQuoteNode } from '@lexical/rich-text';
import {
  $createListItemNode,
  $createListNode,
  $isListItemNode,
  $isListNode,
  INSERT_ORDERED_LIST_COMMAND,
  INSERT_UNORDERED_LIST_COMMAND,
  REMOVE_LIST_COMMAND,
} from '@lexical/list';
import { CodeBlockNode } from '../../TextFormatingPlugin';
import { MentionFormat, MentionNode } from '../../MentionNode';
import {
  $createHiddenMarker,
  $createLinkTextNode,
  $isLinkTextNode,
  getLinkUrl,
  isHiddenMarker,
  linkAddressLabel,
  normalizeLinkUrl,
  stripZeroWidth,
  ZERO_WIDTH_SPACE,
} from './formatMarks';

export type InlineFormat = 'bold' | 'italic' | 'strikethrough' | 'code';

const MARKERS: Record<InlineFormat, string> = {
  bold: '*',
  italic: '_',
  strikethrough: '~',
  code: '`',
};

export type FormatState = {
  bold: boolean;
  italic: boolean;
  strikethrough: boolean;
  code: boolean;
  link: boolean;
  number: boolean;
  bullet: boolean;
  quote: boolean;
  codeBlock: boolean;
  hasSelection: boolean;
  /** the caret on a link or just after it (only spaces between): only the lists can be picked */
  nearLink: boolean;
};

export const EMPTY_FORMAT_STATE: FormatState = {
  bold: false,
  italic: false,
  strikethrough: false,
  code: false,
  link: false,
  number: false,
  bullet: false,
  quote: false,
  codeBlock: false,
  hasSelection: false,
  nearLink: false,
};

/** Opens the Add link popover (LinkDialogPlugin) for the current selection. */
export const OPEN_LINK_DIALOG_COMMAND: LexicalCommand<void> = createCommand('OPEN_LINK_DIALOG');

export const $getCodeBlock = (node: LexicalNode | null): ElementNode | null => {
  let current: LexicalNode | null = node;
  while (current) {
    if (current.getType() === 'codeblock') {
      return current as ElementNode;
    }
    current = current.getParent();
  }
  return null;
};

const $topLevel = (node: LexicalNode): ElementNode | null => {
  try {
    return node.getTopLevelElement() as ElementNode | null;
  } catch (e) {
    return null;
  }
};

const isMarkerToken = (node: LexicalNode | null, marker?: string): node is TextNode =>
  $isTextNode(node) &&
  node.isToken() &&
  !$isLinkTextNode(node) &&
  (marker === undefined ? /^[*_~`]+$/.test(node.getTextContent()) : node.getTextContent() === marker);

/** Text nodes that carry a format of their own (not the hidden markers, not links). */
const $formattableTextNodes = (selection: RangeSelection): Array<TextNode> => {
  if (selection.isCollapsed()) {
    const anchor = selection.anchor.getNode();
    if ($isTextNode(anchor) && !anchor.isToken()) {
      return [anchor];
    }
    // the caret right after an opening marker / before a closing one: the text beside it
    if (isMarkerToken(anchor)) {
      const beside =
        selection.anchor.offset === 0 ? anchor.getPreviousSibling() : anchor.getNextSibling();
      return $isTextNode(beside) && !beside.isToken() ? [beside] : [];
    }
    return [];
  }
  // only the part of each text node the selection takes in (a node it just touches doesn't count)
  const [start, end] = selection.isBackward()
    ? [selection.focus, selection.anchor]
    : [selection.anchor, selection.focus];
  return selection.getNodes().filter((n): n is TextNode => {
    if (!$isTextNode(n) || n.isToken()) {
      return false;
    }
    const text = n.getTextContent();
    const from = start.type === 'text' && start.key === n.getKey() ? start.offset : 0;
    const to = end.type === 'text' && end.key === n.getKey() ? end.offset : text.length;
    return stripZeroWidth(text.slice(from, to)).trim() !== '';
  });
};

const $selectedMentions = (selection: RangeSelection): Array<MentionNode> =>
  selection.getNodes().filter((n): n is MentionNode => n instanceof MentionNode);

export const $getFormatState = (): FormatState => {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) {
    return EMPTY_FORMAT_STATE;
  }
  const anchor = selection.anchor.getNode();
  const top = $topLevel(anchor);
  const textNodes = $formattableTextNodes(selection);
  // mentions in the selection count too (they take bold / italic / strike, never inline code)
  const mentions = selection.isCollapsed() ? [] : $selectedMentions(selection);
  const has = (format: InlineFormat) =>
    textNodes.length + mentions.length > 0 &&
    textNodes.every(n => n.hasFormat(format)) &&
    mentions.every(m => format !== 'code' && m.hasFormat(format));

  return {
    bold: has('bold'),
    italic: has('italic'),
    strikethrough: has('strikethrough'),
    code: has('code'),
    link: selection.isCollapsed()
      ? $isLinkTextNode(anchor)
      : selection.getNodes().some(n => $isLinkTextNode(n)),
    number: $isListNode(top) && top.getListType() === 'number',
    bullet: $isListNode(top) && top.getListType() === 'bullet',
    quote: $isQuoteNode(top),
    codeBlock: !!$getCodeBlock(anchor),
    hasSelection: !selection.isCollapsed(),
    nearLink: $isNearLink(selection),
  };
};

const $isNearLink = (selection: RangeSelection): boolean => {
  if (!selection.isCollapsed()) {
    return selection.getNodes().some(n => $isLinkTextNode(n));
  }
  const node = selection.anchor.getNode();
  if ($isLinkTextNode(node)) {
    return true;
  }
  if ($isTextNode(node)) {
    const before = stripZeroWidth(node.getTextContent().slice(0, selection.anchor.offset));
    return before.trim() === '' && $isLinkTextNode(node.getPreviousSibling());
  }
  if ($isElementNode(node)) {
    return $isLinkTextNode(node.getChildAtIndex(selection.anchor.offset - 1));
  }
  return false;
};

/* ---------------------------------------------------------------------------------------------- */
/* offsets inside one block (paragraph, list item, quote)                                          */
/* ---------------------------------------------------------------------------------------------- */

type Piece = { node: LexicalNode; start: number; end: number };

const $blockPieces = (block: ElementNode): Array<Piece> => {
  const pieces: Array<Piece> = [];
  let offset = 0;
  block.getChildren().forEach(child => {
    const size = child.getTextContentSize();
    pieces.push({ node: child, start: offset, end: offset + size });
    offset += size;
  });
  return pieces;
};

const $pointOffset = (block: ElementNode, pieces: Array<Piece>, point: PointType): number | null => {
  const node = point.getNode();
  if (point.type === 'element' && node.is(block)) {
    const piece = pieces[point.offset];
    return piece ? piece.start : pieces.length ? pieces[pieces.length - 1].end : 0;
  }
  const piece = pieces.find(p => p.node.is(node));
  return piece ? piece.start + point.offset : null;
};

const $blockOf = (point: PointType): ElementNode | null => {
  const node = point.getNode();
  if ($isElementNode(node) && !node.isInline()) {
    return node;
  }
  const parent = node.getParent();
  return parent && $isElementNode(parent) ? parent : null;
};

/** Puts the selection on [start, end) of the block's text. */
const $selectBlockRange = (block: ElementNode, start: number, end: number) => {
  const pieces = $blockPieces(block);
  const locate = (offset: number) => {
    for (const p of pieces) {
      if ($isTextNode(p.node) && offset >= p.start && offset <= p.end) {
        return { key: p.node.getKey(), offset: offset - p.start, type: 'text' as const };
      }
    }
    return { key: block.getKey(), offset: block.getChildrenSize(), type: 'element' as const };
  };
  const a = locate(start);
  const f = locate(end);
  const selection = $createRangeSelection();
  selection.anchor.set(a.key, a.offset, a.type);
  selection.focus.set(f.key, f.offset, f.type);
  $setSelection(selection);
  return selection;
};

/* ---------------------------------------------------------------------------------------------- */
/* bold / italic / strikethrough / inline code                                                     */
/* ---------------------------------------------------------------------------------------------- */

/** The text between two nodes of a line (not counting them), without the caret holders. */
const $textBetween = (from: LexicalNode, to: LexicalNode): string => {
  let text = '';
  let n: LexicalNode | null = from.getNextSibling();
  while (n && !n.is(to)) {
    if (!isMarkerToken(n)) {
      text += n.getTextContent();
    }
    n = n.getNextSibling();
  }
  return stripZeroWidth(text);
};

/**
 * Bold / italic / strike turned on with the caret in inline code: the code takes the format at the
 * caret. An empty code chip gets the format's markers around it ([*][`]|[`][*]); in typed code, the
 * code is split at the caret and a new chip with the format goes in between (`ab`*`|`*`cd`).
 */
const $formatInlineCode = (node: TextNode, offset: number, format: InlineFormat): boolean => {
  const marker = MARKERS[format];
  let codeOpen: LexicalNode | null = node.getPreviousSibling();
  while (codeOpen && !isMarkerToken(codeOpen, '`')) {
    codeOpen = codeOpen.getPreviousSibling();
  }
  let codeClose: LexicalNode | null = node.getNextSibling();
  while (codeClose && !isMarkerToken(codeClose, '`')) {
    codeClose = codeClose.getNextSibling();
  }
  if (!codeOpen || !codeClose) {
    return false;
  }

  // nothing typed in the code yet: the format goes around the chip
  if ($textBetween(codeOpen, codeClose) === '') {
    let n: LexicalNode | null = codeOpen.getNextSibling();
    while (n && !n.is(codeClose)) {
      if ($isTextNode(n) && !n.isToken() && !n.hasFormat(format)) {
        n.toggleFormat(format);
      }
      n = n.getNextSibling();
    }
    codeOpen.insertBefore($createHiddenMarker(marker));
    codeClose.insertAfter($createHiddenMarker(marker));
    const end = stripZeroWidth(node.getTextContent()) === '' ? node.getTextContentSize() : offset;
    node.select(end, end);
    return true;
  }

  // typed code: a new chip with the format at the caret, the code before / after it kept as it is
  const holder = $createTextNode(ZERO_WIDTH_SPACE);
  holder.setFormat(node.getFormat());
  if (!holder.hasFormat(format)) {
    holder.toggleFormat(format);
  }
  const chip = [
    $createHiddenMarker(marker),
    $createHiddenMarker('`'),
    holder,
    $createHiddenMarker('`'),
    $createHiddenMarker(marker),
  ];
  let place: LexicalNode;
  const size = node.getTextContentSize();
  if (offset <= 0 || stripZeroWidth(node.getTextContent().slice(0, offset)) === '') {
    place = node; // at the start of this text
    const before = $textBetween(codeOpen, node) === '';
    if (before) {
      // at the start of the code: the new chip goes before it
      chip.forEach(c => codeOpen?.insertBefore(c));
      holder.select(1, 1);
      return true;
    }
    const split = $createHiddenMarker('`');
    node.insertBefore(split);
    place = split;
    chip.forEach(c => {
      place.insertAfter(c);
      place = c;
    });
    place.insertAfter($createHiddenMarker('`'));
    holder.select(1, 1);
    return true;
  }
  if (offset < size) {
    node.splitText(offset);
  }
  place = node;
  const after = $textBetween(node, codeClose) !== '';
  if (!after) {
    place = codeClose; // at the end of the code: the new chip goes after it
  } else {
    const split = $createHiddenMarker('`');
    place.insertAfter(split);
    place = split;
  }
  chip.forEach(c => {
    place.insertAfter(c);
    place = c;
  });
  if (after) {
    place.insertAfter($createHiddenMarker('`'));
  }
  holder.select(1, 1);
  return true;
};

const $applyInlineFormat = (selection: RangeSelection, format: InlineFormat) => {
  const marker = MARKERS[format];
  const block = $blockOf(selection.anchor);
  if (!block || !block.is($blockOf(selection.focus))) {
    return; // formats stay within one line / list item
  }
  const pieces = $blockPieces(block);
  const anchorOffset = $pointOffset(block, pieces, selection.anchor);
  const focusOffset = $pointOffset(block, pieces, selection.focus);
  if (anchorOffset === null || focusOffset === null) {
    return;
  }
  let start = Math.min(anchorOffset, focusOffset);
  let end = Math.max(anchorOffset, focusOffset);
  // links and mentions are kept whole: no marker inside one
  const isWhole = (p: Piece) => !$isTextNode(p.node) || $isLinkTextNode(p.node);
  if (start !== end && pieces.some(p => isWhole(p) && p.start < end && p.end > start)) {
    return;
  }
  const full = pieces.map(p => p.node.getTextContent()).join('');
  const isWord = (ch: string | undefined) => !!ch && /\w/.test(ch);

  if (start === end) {
    const at = $selectBlockRange(block, start, end);
    const atNode: LexicalNode = at.anchor.getNode();
    // in inline code: bold / italic / strike go on the code (like Slack) - what is typed next stays in
    // the code and takes the format too, sent as *`code`* (no marks inside the backticks)
    if (
      $isTextNode(atNode) &&
      !atNode.isToken() &&
      atNode.hasFormat('code') &&
      format !== 'code' &&
      !(atNode.getStyle() || '').includes('data-triple-backtick: true') &&
      $formatInlineCode(atNode, at.anchor.offset, format)
    ) {
      return;
    }
    const holder = $createTextNode(ZERO_WIDTH_SPACE);
    if ($isTextNode(atNode) && !atNode.isToken()) {
      holder.setFormat(atNode.getFormat()); // inside another format: both
    }
    if (!holder.hasFormat(format)) {
      holder.toggleFormat(format);
    }
    at.insertNodes([$createHiddenMarker(marker), holder, $createHiddenMarker(marker)]);
    holder.select(1, 1);
    return;
  }

  // only the selected letters get the format, also part of a word ("Test" of "TestApp", like
  // Slack): the text is marked with hidden markers directly, and stays selected - so a second format
  // (bold, then strike) goes on the same letters. A typed pair inside a word would not be read as
  // formatting (the message gets a word joiner next to such a marker, see serializeNode)
  const trimmed = full.slice(start, end);
  const coreText = trimmed.trim();
  if (coreText) {
    const coreStart = start + trimmed.indexOf(coreText);
    const coreEnd = coreStart + coreText.length;
    const range = $selectBlockRange(block, coreStart, coreEnd);
    const nodes = range.extract();
    const textNodes = nodes.filter(
      (n): n is TextNode => $isTextNode(n) && !n.isToken() && !isMarkerToken(n)
    );
    // only text in the selection (no other formatting marks in it): marked as it is
    if (textNodes.length && textNodes.length === nodes.length) {
      textNodes.forEach(n => {
        if (!n.hasFormat(format)) {
          n.toggleFormat(format);
        }
      });
      const first = textNodes[0];
      const last = textNodes[textNodes.length - 1];
      first.insertBefore($createHiddenMarker(marker));
      last.insertAfter($createHiddenMarker(marker));
      // the formatted letters stay selected
      const kept = $createRangeSelection();
      kept.anchor.set(first.getKey(), 0, 'text');
      kept.focus.set(last.getKey(), last.getTextContentSize(), 'text');
      $setSelection(kept);
      return;
    }
  }
  // the hidden markers of other formats are not letters: "*hihowar*eyou" is still one word
  const isMarkerAt = (offset: number) =>
    pieces.some(p => offset >= p.start && offset < p.end && isMarkerToken(p.node));
  const letterBefore = (offset: number) => {
    let i = offset - 1;
    while (i >= 0 && isMarkerAt(i)) {
      i--;
    }
    return full[i];
  };
  const letterAfter = (offset: number) => {
    let i = offset;
    while (i < full.length && isMarkerAt(i)) {
      i++;
    }
    return full[i];
  };
  const inWord =
    !!coreText &&
    ((start > 0 && isWord(letterBefore(start)) && isWord(letterAfter(start))) ||
      (end < full.length && isWord(letterAfter(end)) && isWord(letterBefore(end))));
  if (inWord) {
    while (start > 0 && isWord(full[start - 1]) && isWord(full[start])) {
      start--;
    }
    while (end < full.length && isWord(full[end]) && isWord(full[end - 1])) {
      end++;
    }
  }
  const chosen = full.slice(start, end);
  const core = chosen.trim();
  if (!core) {
    return;
  }
  const lead = chosen.slice(0, chosen.indexOf(core));
  const trail = chosen.slice(chosen.indexOf(core) + core.length);
  $selectBlockRange(block, start, end).insertText(`${lead}${marker}${core}${marker}${trail}`);
};

/** The hidden markers around a formatted text node: the nearest ones of that format on each side. */
const $markersAround = (node: TextNode, marker: string): [TextNode | null, TextNode | null] => {
  let before: LexicalNode | null = node.getPreviousSibling();
  while (before && !isMarkerToken(before, marker)) {
    before = before.getPreviousSibling();
  }
  let after: LexicalNode | null = node.getNextSibling();
  while (after && !isMarkerToken(after, marker)) {
    after = after.getNextSibling();
  }
  return [before as TextNode | null, after as TextNode | null];
};

const $removeInlineFormat = (selection: RangeSelection, format: InlineFormat) => {
  const textNodes = $formattableTextNodes(selection).filter(n => n.hasFormat(format));
  if (!textNodes.length) {
    return;
  }
  const markersFor = (n: TextNode) => {
    const style = n.getStyle() || '';
    const marker =
      format === 'code' && style.includes('data-triple-backtick: true') ? '```' : MARKERS[format];
    return $markersAround(n, marker);
  };

  if (selection.isCollapsed()) {
    const node = textNodes[0];
    const [open, close] = markersFor(node);
    if (!open || !close) {
      return;
    }
    // nothing typed in the run yet: the run goes away
    let between: LexicalNode | null = open.getNextSibling();
    let isEmpty = true;
    while (between && !between.is(close)) {
      if (!isMarkerToken(between) && stripZeroWidth(between.getTextContent()) !== '') {
        isEmpty = false;
      }
      between = between.getNextSibling();
    }
    // bold / italic / strike on an empty code chip: the chip stays, without that format
    if (isEmpty && node.hasFormat('code') && format !== 'code') {
      let n: LexicalNode | null = open.getNextSibling();
      while (n && !n.is(close)) {
        if ($isTextNode(n) && !n.isToken() && n.hasFormat(format)) {
          n.toggleFormat(format);
        }
        n = n.getNextSibling();
      }
      open.remove();
      close.remove();
      node.select(node.getTextContentSize(), node.getTextContentSize());
      return;
    }
    // the remaining formats of the run (bold code without the code: bold), kept for what is typed next
    const kept = $createTextNode(ZERO_WIDTH_SPACE);
    kept.setFormat(node.getFormat());
    kept.toggleFormat(format);
    const keepsFormat = node.hasFormat('code') && kept.getFormat() !== 0;
    if (isEmpty && keepsFormat) {
      open.insertBefore(kept);
      let n: LexicalNode | null = open;
      while (n) {
        const next: LexicalNode | null = n.is(close) ? null : n.getNextSibling();
        n.remove();
        n = next;
      }
      kept.select(1, 1);
      return;
    }
    if (isEmpty) {
      const place = $createTextNode('');
      open.insertBefore(place);
      let n: LexicalNode | null = open;
      while (n) {
        const next: LexicalNode | null = n.is(close) ? null : n.getNextSibling();
        n.remove();
        n = next;
      }
      place.select(0, 0);
      return;
    }
    // text in the run: carry on typing after it, without the format - in bold code (and the like)
    // with the formats it keeps: still code when bold is turned off, still bold when the code is
    if (keepsFormat) {
      if (kept.hasFormat('code')) {
        const reopen = $createHiddenMarker('`');
        close.insertAfter(reopen);
        reopen.insertAfter(kept);
        kept.insertAfter($createHiddenMarker('`'));
      } else {
        close.insertAfter(kept);
      }
      kept.select(1, 1);
      return;
    }
    const after = $createTextNode(ZERO_WIDTH_SPACE);
    close.insertAfter(after);
    after.select(1, 1);
    return;
  }

  const markers = new Set<TextNode>();
  const formatted = new Set<TextNode>();
  textNodes.forEach(n => {
    const [open, close] = markersFor(n);
    if (open && close) {
      markers.add(open);
      markers.add(close);
      // the whole run between them loses the format (this also has the box re-read the line)
      let between: LexicalNode | null = open.getNextSibling();
      while (between && !between.is(close)) {
        if ($isTextNode(between) && !between.isToken() && between.hasFormat(format)) {
          formatted.add(between);
        }
        between = between.getNextSibling();
      }
    }
  });
  const first = textNodes[0];
  const last = textNodes[textNodes.length - 1];
  markers.forEach(m => m.remove());
  formatted.forEach(n => n.toggleFormat(format));
  // the text stays selected, so the next format (strike off after bold off) goes on it too
  if (first.isAttached() && last.isAttached()) {
    const kept = $createRangeSelection();
    kept.anchor.set(first.getKey(), 0, 'text');
    kept.focus.set(last.getKey(), last.getTextContentSize(), 'text');
    $setSelection(kept);
  } else if (last.isAttached()) {
    last.selectEnd();
  }
};

/**
 * A selection with mentions in it (like Slack): the mentions take bold / italic / strike themselves
 * (sent around the mention), and the text either side of them is formatted as usual, piece by piece.
 */
const $toggleFormatWithMentions = (
  selection: RangeSelection,
  format: InlineFormat,
  mentions: Array<MentionNode>
) => {
  const on = !$getFormatState()[format];
  if (format !== 'code') {
    mentions.forEach(mention => mention.setFormat(format, on));
  }
  // the selected text between / beside the mentions, in pieces of one line each
  const [start, end] = selection.isBackward()
    ? [selection.focus, selection.anchor]
    : [selection.anchor, selection.focus];
  const groups: Array<Array<TextNode>> = [];
  let current: Array<TextNode> = [];
  selection.getNodes().forEach(node => {
    const prev = current[current.length - 1];
    if ($isTextNode(node) && !$isLinkTextNode(node) && (!prev || prev.getParent()?.is(node.getParent()))) {
      current.push(node);
      return;
    }
    if (current.length) {
      groups.push(current);
    }
    current = $isTextNode(node) && !$isLinkTextNode(node) ? [node] : [];
  });
  if (current.length) {
    groups.push(current);
  }
  type Piece = { nodes: Array<TextNode>; from: number; to: number };
  const pieces: Array<Piece> = [];
  groups.forEach(group => {
    const texts = group.filter(n => !n.isToken());
    if (!texts.length) {
      return;
    }
    const first = texts[0];
    const last = texts[texts.length - 1];
    let from = start.type === 'text' && start.key === first.getKey() ? start.offset : 0;
    let to = end.type === 'text' && end.key === last.getKey() ? end.offset : last.getTextContentSize();
    // spaces at the ends of the piece stay outside its marks
    const firstText = first.getTextContent();
    while (from < (first.is(last) ? to : firstText.length) && /[\s\u200B]/.test(firstText[from])) {
      from++;
    }
    const lastText = last.getTextContent();
    while (to > (first.is(last) ? from : 0) && /[\s\u200B]/.test(lastText[to - 1])) {
      to--;
    }
    const chosen = first.is(last)
      ? firstText.slice(from, to)
      : firstText.slice(from) + texts.slice(1, -1).map(n => n.getTextContent()).join('') + lastText.slice(0, to);
    if (stripZeroWidth(chosen).trim()) {
      pieces.push({ nodes: texts, from, to });
    }
  });
  const marker = MARKERS[format];
  // the whole selection afterwards: from its first node to its last (text or mention)
  let selFirst: LexicalNode | null = null;
  let selLast: LexicalNode | null = null;
  const take = (node: LexicalNode) => {
    if (!selFirst || node.isBefore(selFirst)) {
      selFirst = node;
    }
    if (!selLast || selLast.isBefore(node)) {
      selLast = node;
    }
  };
  mentions.forEach(take);
  pieces.forEach(({ nodes, from, to }) => {
    const range = $createRangeSelection();
    range.anchor.set(nodes[0].getKey(), from, 'text');
    range.focus.set(nodes[nodes.length - 1].getKey(), to, 'text');
    $setSelection(range);
    if (on) {
      const picked = range
        .extract()
        .filter((n): n is TextNode => $isTextNode(n) && !n.isToken());
      if (!picked.length || picked.every(n => n.hasFormat(format))) {
        picked.forEach(take);
        return;
      }
      picked.forEach(n => {
        if (!n.hasFormat(format)) {
          n.toggleFormat(format);
        }
      });
      picked[0].insertBefore($createHiddenMarker(marker));
      picked[picked.length - 1].insertAfter($createHiddenMarker(marker));
      picked.forEach(take);
    } else {
      const picked = range.extract().filter((n): n is TextNode => $isTextNode(n) && !n.isToken());
      $removeInlineFormat(range, format);
      picked.filter(n => n.isAttached()).forEach(take);
    }
  });
  // everything that was selected stays selected
  const firstNode = selFirst as LexicalNode | null;
  const lastNode = selLast as LexicalNode | null;
  if (firstNode && lastNode && firstNode.isAttached() && lastNode.isAttached()) {
    const kept = $createRangeSelection();
    if ($isTextNode(firstNode)) {
      kept.anchor.set(firstNode.getKey(), 0, 'text');
    } else {
      kept.anchor.set(firstNode.getParentOrThrow().getKey(), firstNode.getIndexWithinParent(), 'element');
    }
    if ($isTextNode(lastNode)) {
      kept.focus.set(lastNode.getKey(), lastNode.getTextContentSize(), 'text');
    } else {
      kept.focus.set(lastNode.getParentOrThrow().getKey(), lastNode.getIndexWithinParent() + 1, 'element');
    }
    $setSelection(kept);
  }
};


/* ---------------------------------------------------------------------------------------------- */
/* mentions                                                                                        */
/* ---------------------------------------------------------------------------------------------- */

const MENTION_MARKER_FORMATS: Record<string, MentionFormat | undefined> = {
  '*': 'bold',
  _: 'italic',
  '~': 'strikethrough',
};
const TEXT_MARKER_FORMATS: Record<string, InlineFormat | undefined> = {
  '*': 'bold',
  _: 'italic',
  '~': 'strikethrough',
  '`': 'code',
};

const isEmptyRunHolder = (node: LexicalNode): boolean =>
  $isTextNode(node) && !node.isToken() && stripZeroWidth(node.getTextContent()) === '';

/** Takes out the format runs left with nothing in them ("*" + caret holder + "*"), except `keep`'s. */
const $dropEmptyRuns = (block: ElementNode, keep: LexicalNode) => {
  let changed = true;
  while (changed) {
    changed = false;
    const children = block.getChildren();
    for (let i = 0; i < children.length && !changed; i++) {
      const opener = children[i];
      if (!isHiddenMarker(opener)) {
        continue;
      }
      let j = i + 1;
      while (j < children.length && isEmptyRunHolder(children[j]) && !children[j].is(keep)) {
        j++;
      }
      const closer = children[j];
      if (closer && isHiddenMarker(closer) && closer.getTextContent() === opener.getTextContent()) {
        children.slice(i, j + 1).forEach(n => n.remove());
        changed = true;
      }
    }
  }
};

/**
 * A mention picked with formats on at the caret (bold turned on, then "@"): the formats close before
 * the mention, which takes bold / italic / strike itself, and open again after it, so the text typed
 * next keeps them - the format marks never end up either side of the mention on their own.
 */
export const $insertMention = (mention: MentionNode) => {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) {
    return;
  }
  const plainInsert = () => selection.insertNodes([mention, $createTextNode(' ')]);
  const anchorNode = selection.anchor.getNode();
  const block = $isTextNode(anchorNode) ? anchorNode.getParent() : null;
  if (
    !selection.isCollapsed() ||
    $getCodeBlock(anchorNode) ||
    !$isTextNode(anchorNode) ||
    !$isElementNode(block)
  ) {
    plainInsert();
    return;
  }
  const { offset } = selection.anchor;
  const textNode: TextNode = anchorNode;
  let left: LexicalNode | null;
  if (isHiddenMarker(anchorNode)) {
    left = offset > 0 ? anchorNode : anchorNode.getPreviousSibling();
  } else if (offset >= textNode.getTextContentSize()) {
    left = textNode;
  } else if (offset <= 0) {
    left = textNode.getPreviousSibling();
  } else {
    [left] = textNode.splitText(offset);
  }
  // the format marks still open at the caret
  const open: Array<string> = [];
  for (const child of block.getChildren()) {
    if (left === null) {
      break;
    }
    if (isHiddenMarker(child)) {
      const marker = child.getTextContent();
      if (open[open.length - 1] === marker) {
        open.pop();
      } else {
        open.push(marker);
      }
    }
    if (child.is(left)) {
      break;
    }
  }
  if (!open.length) {
    plainInsert();
    return;
  }
  open.forEach(marker => {
    const format = MENTION_MARKER_FORMATS[marker];
    if (format) {
      mention.setFormat(format, true);
    }
  });
  let cursor: LexicalNode | null = left;
  const place = (node: LexicalNode) => {
    if (cursor) {
      cursor.insertAfter(node);
    } else {
      const first = block.getFirstChild();
      if (first) {
        first.insertBefore(node);
      } else {
        block.append(node);
      }
    }
    cursor = node;
  };
  [...open].reverse().forEach(marker => place($createHiddenMarker(marker)));
  place(mention);
  place($createTextNode(' '));
  open.forEach(marker => place($createHiddenMarker(marker)));
  const holder = $createTextNode(ZERO_WIDTH_SPACE);
  open.forEach(marker => {
    const format = TEXT_MARKER_FORMATS[marker];
    if (format && !holder.hasFormat(format)) {
      holder.toggleFormat(format);
    }
  });
  place(holder);
  $dropEmptyRuns(block, holder);
  holder.select(1, 1);
};

export const $toggleInlineFormat = (format: InlineFormat) => {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || $getCodeBlock(selection.anchor.getNode())) {
    return;
  }
  const mentions = selection.isCollapsed() ? [] : $selectedMentions(selection);
  if (mentions.length) {
    $toggleFormatWithMentions(selection, format, mentions);
    return;
  }
  if ($getFormatState()[format]) {
    $removeInlineFormat(selection, format);
  } else {
    $applyInlineFormat(selection, format);
  }
};

/* ---------------------------------------------------------------------------------------------- */
/* lists, quote, code block                                                                        */
/* ---------------------------------------------------------------------------------------------- */

/** The code block box's lines (its nodes between the line breaks), each one moved out as it is. */
const $takeCodeBlockLines = (codeBlock: ElementNode): Array<Array<LexicalNode>> => {
  const lines: Array<Array<LexicalNode>> = [[]];
  codeBlock.getChildren().forEach(child => {
    if ($isLineBreakNode(child)) {
      child.remove();
      lines.push([]);
    } else {
      lines[lines.length - 1].push(child);
    }
  });
  return lines;
};

const hasText = (line: Array<LexicalNode>) =>
  line.some(node => stripZeroWidth(node.getTextContent()).trim() !== '');

/**
 * A list picked in the code block box (like Slack): the box becomes the list, a line of the code per
 * item (empty lines dropped); its text is kept.
 */
const $codeBlockToList = (codeBlock: ElementNode, type: 'number' | 'bullet') => {
  const lines = $takeCodeBlockLines(codeBlock).filter(hasText);
  const list = $createListNode(type);
  (lines.length ? lines : [[]]).forEach(line => {
    const item = $createListItemNode();
    line.forEach(node => item.append(node));
    list.append(item);
  });
  codeBlock.replace(list);
  list.selectEnd();
};

/** The quote picked in the code block box: the box becomes a quote, its lines and text kept. */
const $codeBlockToQuote = (codeBlock: ElementNode) => {
  const quote = $createQuoteNode();
  codeBlock.getChildren().forEach(child => quote.append(child));
  codeBlock.replace(quote);
  quote.selectEnd();
};

export const $toggleList = (editor: LexicalEditor, type: 'number' | 'bullet') => {
  const state = $getFormatState();
  if (state.codeBlock) {
    const selection = $getSelection();
    const codeBlock = $isRangeSelection(selection) ? $getCodeBlock(selection.anchor.getNode()) : null;
    if (codeBlock) {
      $codeBlockToList(codeBlock, type);
    }
    return;
  }
  if (state[type]) {
    editor.dispatchCommand(REMOVE_LIST_COMMAND, undefined);
  } else {
    editor.dispatchCommand(
      type === 'number' ? INSERT_ORDERED_LIST_COMMAND : INSERT_UNORDERED_LIST_COMMAND,
      undefined
    );
  }
};

export const $toggleQuote = () => {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) {
    return;
  }
  const codeBlock = $getCodeBlock(selection.anchor.getNode());
  if (codeBlock) {
    $codeBlockToQuote(codeBlock);
    return;
  }
  const isQuote = $getFormatState().quote;
  $setBlocksType(selection, () => (isQuote ? $createParagraphNode() : $createQuoteNode()));
};

export const $toggleCodeBlock = () => {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) {
    return;
  }
  const anchor = selection.anchor.getNode();
  const codeBlock = $getCodeBlock(anchor);
  if (codeBlock) {
    // back to a plain line, its text kept
    const paragraph = $createParagraphNode();
    codeBlock.getChildren().forEach(child => paragraph.append(child));
    codeBlock.replace(paragraph);
    paragraph.selectEnd();
    return;
  }
  const top = $topLevel(anchor);
  const box = new CodeBlockNode();
  if (top && $isParagraphNode(top)) {
    // the line becomes the code: its text without the formats (bold / italic / strike / code turned
    // on before leave no markers in the code)
    $appendCodeText(box, $plainCodeText(top));
    top.replace(box);
    box.selectEnd();
    return;
  }

  // a list item becomes the code (like Slack): the item leaves the list, its text in a box under the
  // items before it; the items after it carry on in a list under the box
  const item = $nearestListItem(anchor);
  const list = item?.getParent();
  if (item && $isListNode(list)) {
    $appendCodeText(box, $plainCodeText(item));
    const index = item.getIndexWithinParent();
    const after = list.getChildren().slice(index + 1);
    list.insertAfter(box);
    if (after.length) {
      const rest = $createListNode(list.getListType(), (list.getStart() || 1) + index);
      after.forEach(child => rest.append(child));
      box.insertAfter(rest);
    }
    item.remove();
    if (list.getChildrenSize() === 0) {
      list.remove();
    }
    box.selectEnd();
    return;
  }
  // the quote becomes the code, its lines kept
  if (top && $isQuoteNode(top)) {
    $appendCodeText(box, $plainCodeText(top));
    top.replace(box);
    box.selectEnd();
    return;
  }
  if (top) {
    top.insertAfter(box);
    box.select(0, 0);
  }
};

const $nearestListItem = (node: LexicalNode): ElementNode | null => {
  let current: LexicalNode | null = node;
  while (current) {
    if ($isListItemNode(current)) {
      return current;
    }
    current = current.getParent();
  }
  return null;
};

/** A line's text as the code takes it: no hidden markers, a link as its text (a chip as its address). */
const $plainCodeText = (block: ElementNode): string =>
  stripZeroWidth(
    block
      .getChildren()
      .map(child => {
        if ($isLineBreakNode(child)) {
          return '\n';
        }
        if (isMarkerToken(child)) {
          return '';
        }
        if ($isLinkTextNode(child)) {
          const url = getLinkUrl(child as TextNode);
          return child.getTextContent() === linkAddressLabel(url) ? url : child.getTextContent();
        }
        return child.getTextContent();
      })
      .join('')
  );

/** Text into the code block box, a line break node between its lines. */
const $appendCodeText = (box: ElementNode, text: string) => {
  if (!text) {
    return;
  }
  text.split('\n').forEach((line, i) => {
    if (i > 0) {
      box.append($createLineBreakNode());
    }
    if (line) {
      box.append($createTextNode(line));
    }
  });
};

/* ---------------------------------------------------------------------------------------------- */
/* links                                                                                           */
/* ---------------------------------------------------------------------------------------------- */

/** The selected text without the hidden markers (the Add link popover's TEXT field). */
export const $getSelectedPlainText = (): string => {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || selection.isCollapsed()) {
    return '';
  }
  const block = $blockOf(selection.anchor);
  if (!block || !block.is($blockOf(selection.focus))) {
    return stripZeroWidth(selection.getTextContent()).trim();
  }
  const pieces = $blockPieces(block);
  const a = $pointOffset(block, pieces, selection.anchor);
  const f = $pointOffset(block, pieces, selection.focus);
  if (a === null || f === null) {
    return '';
  }
  const [start, end] = [Math.min(a, f), Math.max(a, f)];
  const text = pieces
    .filter(p => !isMarkerToken(p.node) && p.end > start && p.start < end)
    .map(p =>
      p.node.getTextContent().slice(Math.max(0, start - p.start), Math.min(p.end, end) - p.start)
    )
    .join('');
  return stripZeroWidth(text).trim();
};

const LINK_RUN_FORMATS: Record<string, TextFormatType | null> = {
  '*': 'bold',
  _: 'italic',
  '~': 'strikethrough',
  '`': null, // a link is not code: the inline code is closed around it
};

const isZeroWidthText = (node: LexicalNode | null) =>
  $isTextNode(node) && !node.isToken() && stripZeroWidth(node.getTextContent()) === '';

/**
 * A link added inside bold / italic / strike text (or inline code): the run's markers are closed
 * before the link and opened again after it, so neither side shows a stray marker. The link takes the
 * run's bold / italic / strike (sent as *[text](https://address)*) and, after a space, the caret
 * carries on in the same format. Returns false when the link is not inside such a run.
 */
const $fitLinkInFormattedRun = (link: TextNode): boolean => {
  const parent = link.getParent();
  if (!parent) {
    return false;
  }
  const open: Array<string> = [];
  for (const child of parent.getChildren()) {
    if (child.is(link)) {
      break;
    }
    if (isMarkerToken(child)) {
      const marker = child.getTextContent();
      if (open[open.length - 1] === marker) {
        open.pop();
      } else {
        open.push(marker);
      }
    }
  }
  if (!open.length) {
    return false;
  }

  // the link in the run's formats
  open.forEach(marker => {
    const format = LINK_RUN_FORMATS[marker];
    if (format && !link.hasFormat(format)) {
      link.toggleFormat(format);
    }
  });

  // close the run before the link - or drop it, when nothing was typed in it yet
  const closers = [...open].reverse().map(marker => $createHiddenMarker(marker));
  let before: LexicalNode | null = link.getPreviousSibling();
  while (before && isZeroWidthText(before)) {
    before = before.getPreviousSibling();
  }
  const openersBefore: Array<LexicalNode> = [];
  let scan: LexicalNode | null = before;
  for (let i = open.length - 1; i >= 0; i--) {
    if (!isMarkerToken(scan, open[i])) {
      break;
    }
    openersBefore.unshift(scan as LexicalNode);
    scan = (scan as LexicalNode).getPreviousSibling();
  }
  if (openersBefore.length === open.length) {
    let n: LexicalNode | null = openersBefore[0];
    while (n && !n.is(link)) {
      const next: LexicalNode | null = n.getNextSibling();
      n.remove();
      n = next;
    }
  } else {
    closers.forEach(closer => link.insertBefore(closer));
  }

  // a space after the link, then the run opened again: what is typed next is in the same format
  const space = $createTextNode(' ');
  link.insertAfter(space);
  let at: LexicalNode = space;
  open.forEach(marker => {
    const opener = $createHiddenMarker(marker);
    at.insertAfter(opener);
    at = opener;
  });
  const holder = $createTextNode(ZERO_WIDTH_SPACE);
  open.forEach(marker => holder.toggleFormat(LINK_RUN_FORMATS[marker] || 'code'));
  at.insertAfter(holder);
  // an empty holder left after the link by the format button goes
  const rest = holder.getNextSibling();
  if (isZeroWidthText(rest)) {
    rest?.remove();
  }
  holder.select(1, 1);
  return true;
};

const LINK_FORMATS: Array<TextFormatType> = ['bold', 'italic', 'strikethrough'];

/** Markers left without their partner on a line (their text replaced by a link) are taken away. */
const $dropUnpairedMarkers = (parent: ElementNode | null) => {
  if (!parent) {
    return;
  }
  const open: Array<TextNode> = [];
  parent.getChildren().forEach(child => {
    if (!isMarkerToken(child)) {
      return;
    }
    const top = open[open.length - 1];
    if (top && top.getTextContent() === child.getTextContent()) {
      open.pop();
    } else {
      open.push(child);
    }
  });
  open.forEach(marker => marker.remove());
};

/**
 * A web address typed in the box ("www.beldex.io", "https://..."): when a space is typed after it,
 * it becomes a link chip, as a pasted address does (like Slack). Not in inline code or a code
 * block, and not when it ends in punctuation (the end of a sentence: "...see www.beldex.io.").
 * True when the address was turned into a link (the space after it is put in too).
 */
export const $autoLinkTypedAddress = (): boolean => {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) {
    return false;
  }
  const node = selection.anchor.getNode();
  if (
    !$isTextNode(node) ||
    node.isToken() ||
    $isLinkTextNode(node) ||
    node.hasFormat('code') ||
    $getCodeBlock(node)
  ) {
    return false;
  }
  const offset = selection.anchor.offset;
  const before = node.getTextContent().slice(0, offset);
  const match = before.match(/(?:^|[\s\u200B])((?:https?:\/\/|www\.)[^\s\u200B]+)$/i);
  const address = match?.[1];
  if (
    !address ||
    /[.,!?;:'")\]]$/.test(address) ||
    // "www." with nothing after it, or no dot after "www." ("www.beldex" is still being typed)
    (/^www\./i.test(address) && !/^www\.[^.\s]+\.[^.\s]/i.test(address))
  ) {
    return false;
  }
  const range = $createRangeSelection();
  range.anchor.set(node.getKey(), offset - address.length, 'text');
  range.focus.set(node.getKey(), offset, 'text');
  $setSelection(range);
  $insertLink(null, '', address);
  return true;
};

export const $insertLink = (saved: RangeSelection | null, text: string, url: string) => {
  const href = normalizeLinkUrl(url);
  const label = text.trim() || href;
  if (!href) {
    return;
  }
  if (saved) {
    $setSelection(saved.clone());
  }
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || $getCodeBlock(selection.anchor.getNode())) {
    return;
  }
  // a link put over bold / italic / strike text keeps that format
  const picked = selection.isCollapsed()
    ? []
    : selection
        .getNodes()
        .filter(
          (n): n is TextNode =>
            $isTextNode(n) &&
            !isMarkerToken(n as LexicalNode) &&
            !$isLinkTextNode(n) &&
            stripZeroWidth((n as TextNode).getTextContent()) !== ''
        );
  const keptFormats = LINK_FORMATS.filter(
    format => picked.length > 0 && picked.every(n => n.hasFormat(format))
  );
  const link = $createLinkTextNode(label, href);
  selection.insertNodes([link]);
  const fitted = $fitLinkInFormattedRun(link);
  $dropUnpairedMarkers(link.getParent());
  if (fitted) {
    return;
  }
  keptFormats.forEach(format => {
    if (!link.hasFormat(format)) {
      link.toggleFormat(format);
    }
  });
  // a plain space after it to carry on typing
  const next = link.getNextSibling();
  if ($isTextNode(next) && !next.isToken() && next.getTextContent().startsWith(' ')) {
    next.select(1, 1);
  } else {
    const space = $createTextNode(' ');
    link.insertAfter(space);
    space.select(1, 1);
  }
};

/** The link under the caret becomes plain text again. */
export const $removeLink = () => {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) {
    return;
  }
  const links = (selection.isCollapsed()
    ? [selection.anchor.getNode()]
    : selection.getNodes()
  ).filter(n => $isLinkTextNode(n)) as Array<TextNode>;
  let lastText: TextNode | null = null;
  links.forEach(link => {
    const plain = $createTextNode(link.getTextContent());
    link.replace(plain);
    lastText = plain;
  });
  if (lastText) {
    (lastText as TextNode).selectEnd();
  }
};
