import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useDispatch } from 'react-redux';
import { shell } from 'electron';
import LinkifyIt from 'linkify-it';

import { RenderTextCallbackType } from '../../../../types/Util';
import { getEmojiSizeClass, SizeClassType } from '../../../../util/emoji';
import { AddMentions } from '../../AddMentions';
import { AddNewLines } from '../../AddNewLines';
import { Emojify } from '../../Emojify';
import { MessageInteraction } from '../../../../interactions';
import { updateConfirmModal } from '../../../../state/ducks/modalDialog';
import { LinkPreviews } from '../../../../util/linkPreviews';
import { BchatButtonColor } from '../../../basic/BchatButton';
import { BchatIcon } from '../../../icon/BchatIcon';
import React from 'react';
import { codeWithNames } from '../../../../util/codeMentions';
import { joinAdjacentInlineCode } from '../../../../util/joinInlineCode';

const linkify = LinkifyIt();

/** A click on a link in a message: the Open Link popup (open it, or copy the address). */
const useOpenLinkConfirm = () => {
  const dispatch = useDispatch();
  return useCallback((e: React.MouseEvent, url: string) => {
    e.preventDefault();
    e.stopPropagation();

    const openLink = () => {
      void shell.openExternal(url);
    };

    dispatch(
      updateConfirmModal({
        title: window.i18n('linkVisitWarningTitle'),
        message: window.i18n('linkVisitWarningMessage', [
          `<span class="confirm-highlight">${String(url)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')}</span>`,
        ]),
        okText: window.i18n('openLink'),
        cancelText: window.i18n('editMenuCopy'),
        showExitIcon: true,
        iconShow: true,
        customIcon: <BchatIcon iconType="openLink" iconSize={30} />,
        okTheme: BchatButtonColor.Primary,
        onClickOk: openLink,
        onClickClose: () => {
          dispatch(updateConfirmModal(null));
        },
        onClickCancel: () => {
          MessageInteraction.copyBodyToClipboard(url);
        },
        okIcon: { icon: 'openLinkBtn', size: 15 },
        cancelIcon: { icon: 'copy', size: 18 },
      })
    );
  }, []);
};

/** Links in code are clickable in the message itself - not in a preview, a quote or a search result. */
const CodeLinksContext = createContext(false);

/**
 * Code (a code block, inline code) with the web addresses in it clickable (the Open Link popup, as
 * in the message text). Only addresses typed with http:// or https:// - a file name like "main.py"
 * in the code stays text.
 */
const CodeLinks = ({ text }: { text: string }): JSX.Element => {
  const onLinkClick = useOpenLinkConfirm();
  const linksOn = useContext(CodeLinksContext);
  const matches = (linksOn ? linkify.match(text) || [] : []).filter(
    (m: { text: string; url: string }) =>
      /^https?:\/\//i.test(m.text) && !LinkPreviews.isLinkSneaky(m.url)
  );
  if (!matches.length) {
    return <>{text}</>;
  }
  const parts: Array<React.ReactNode> = [];
  let last = 0;
  matches.forEach((m: { index: number; lastIndex: number; url: string; text: string }, i: number) => {
    if (last < m.index) {
      parts.push(text.slice(last, m.index));
    }
    parts.push(
      <a key={i} href={m.url} onClick={e => onLinkClick(e, m.url)}>
        {m.text}
      </a>
    );
    last = m.lastIndex;
  });
  if (last < text.length) {
    parts.push(text.slice(last));
  }
  return <>{parts}</>;
};

export const MessageCodeBlock = ({ code }: { code: string }) => {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    window.clipboard?.writeText(codeWithNames(code).replace(/\u2060/g, ''));
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2000);
  };
  return (
    <span className="code-card">
      <span className="code-card__head">
        <span className="code-card__label">{window.i18n('codeBlockLabel')}</span>
        <button
          type="button"
          className={copied ? 'code-card__copy is-copied' : 'code-card__copy'}
          onClick={copy}
        >
          {copied ? (
            <svg width="11" height="9" viewBox="0 0 8 6.4" aria-hidden="true">
              <path
                d="M0 3.2L1.12 2.08L2.88 3.84L6.88 0L8 1.12L2.88 6.08L0 3.2Z"
                fill="currentColor"
              />
            </svg>
          ) : (
            <svg width="16" height="16" viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <rect x="4" y="1" width="7" height="7" stroke="currentColor" strokeWidth="0.9" />
              <rect x="1" y="4" width="7" height="7" className="code-card__copy-front" stroke="currentColor" strokeWidth="0.9" />
            </svg>
          )}
          {copied ? window.i18n('codeBlockCopied') : window.i18n('editMenuCopy')}
        </button>
      </span>
      <code className="code-block">
        <AddMentions
          text={code}
          isGroup={true}
          renderOther={({ text: codeText, key }) => <CodeLinks key={key} text={codeText} />}
        />
      </code>
    </span>
  );
};

type Props = {
  text: string;
  disableJumbomoji: boolean;
  disableLinks: boolean;
  isGroup: boolean;
  isConvoListItem?: boolean;
};

export const renderTextDefault: RenderTextCallbackType = ({ text }) => <>{text}</>;

// a short preview (chat list, the reply over the message box) shows a ``` code block as its code in
// the inline code style - each line its own `code` - without the ``` marks around it
const previewCodeBlocks = (text: string) =>
  text.replace(/```\n?([\s\S]*?)\n?```/g, (_m, code: string) =>
    code
      .split('\n')
      .map(line => (line.trim() && !line.includes('`') ? `\`${line.trim()}\`` : line))
      .join('\n')
  );

const renderNewLines: RenderTextCallbackType = ({
  text: rawText,
  key,
  isGroup,
  isConvoListItem,
}) => {
  // the preview's lines are split up below: a code block spanning lines is turned into code first
  const textWithNewLines = isConvoListItem ? previewCodeBlocks(rawText) : rawText;
  const hasBlockMarkdown = /(^|\n)(```|>\s|[-*]\s|\d+\.\s)/.test(textWithNewLines);

  if (!isConvoListItem && hasBlockMarkdown) {
    return (
      <span key={key}>{renderMarkdownBlocks(textWithNewLines, isConvoListItem, isGroup)}</span>
    );
  }

  const renderOther = isGroup ? renderFormattedFirst : renderFormatted;
  return (
    <AddNewLines
      key={key}
      text={textWithNewLines}
      renderNonNewLine={renderOther}
      isGroup={isGroup}
      isConvoListItem={isConvoListItem}
    />
  );
};

export const renderFormattedFirst: RenderTextCallbackType = ({
  text,
  key,
  isGroup,
  isConvoListItem,
}) => {
  if (!text) return <></>;

  return (
    <span key={key}>
      {renderMarkdownBlocks(text, isConvoListItem, isGroup).map((part, i) => (
        <React.Fragment key={`${key}-${i}`}>{part}</React.Fragment>
      ))}
    </span>
  );
};

const renderFormatted: RenderTextCallbackType = ({ text, key, isGroup, isConvoListItem }) => {
  if (!text) return <></>;
  return <span key={key}>{renderMarkdownBlocks(text, isConvoListItem, isGroup)}</span>;
};

const renderEmoji = ({
  text,
  key,
  sizeClass,
  renderNonEmoji,
  isGroup,
  isConvoListItem,
}: {
  text: string;
  key: number;
  sizeClass: SizeClassType;
  renderNonEmoji: RenderTextCallbackType;
  isGroup: boolean;
  isConvoListItem?: boolean;
}) => {
  return (
    <Emojify
      key={key}
      text={text}
      sizeClass={sizeClass}
      renderNonEmoji={renderNonEmoji}
      isGroup={isGroup}
      isConvoListItem={isConvoListItem}
    />
  );
};

const SelectableText = ({ children }: { children: JSX.Element }): JSX.Element => {
  const ref = useRef<HTMLSpanElement>(null);
  // inline code pieces side by side (`ab`_`cd`_, a format changed part way) show as one chip
  useLayoutEffect(() => {
    joinAdjacentInlineCode(ref.current, 'code.inline-code');
  });
  return (
    <span
      ref={ref}
      className="text-selectable"
      onDragStart={(e: any) => {
        e.preventDefault();
        e.stopPropagation();
        return false;
      }}
    >
      {children}
    </span>
  );
};

const JsxSelectable = (jsx: JSX.Element): JSX.Element => <SelectableText>{jsx}</SelectableText>;

export const MessageBody = (props: Props) => {
  const { text, disableJumbomoji, disableLinks, isGroup, isConvoListItem } = props;
  const sizeClass: SizeClassType = disableJumbomoji ? 'default' : getEmojiSizeClass(text);

  if (disableLinks) {
    return JsxSelectable(
      renderEmoji({
        text,
        sizeClass,
        key: 0,
        renderNonEmoji: renderNewLines,
        isGroup,
        isConvoListItem,
      })
    );
  }

  // ``` code blocks (opened at the start of a line) are cut out first, so the link finder and the line
  // formatting never split or change the code inside them
  const segments: { content: string; isCode: boolean }[] = [];
  const codeRegex = /((?:^|\n)```[\s\S]*?```)/g;

  const parts = text.split(codeRegex);

  parts.forEach(part => {
    if (!part) return;
    const block = part.replace(/^\n/, '');
    if (block.startsWith('```') && block.length > 6 && block.endsWith('```')) {
      const code = block.slice(3, -3).replace(/^\n/, '').replace(/\n$/, '');
      if (code.trim()) {
        segments.push({ content: code, isCode: true });
        return;
      }
    }
    segments.push({ content: part, isCode: false });
  });
  // the line breaks either side of a block belong to the block (it is a block of its own)
  segments.forEach((seg, i) => {
    if (seg.isCode) {
      return;
    }
    if (segments[i + 1]?.isCode) {
      seg.content = seg.content.replace(/\n$/, '');
    }
    if (segments[i - 1]?.isCode) {
      seg.content = seg.content.replace(/^\n/, '');
    }
  });

  return JsxSelectable(
    <CodeLinksContext.Provider value={!isConvoListItem}>
      <span>
        {segments.map((seg, i) => {
          if (seg.isCode) {
            return isConvoListItem ? (
              <code key={i} className="inline-code">
                {codeWithNames(seg.content.replace(/\n+/g, ' '))}
              </code>
            ) : (
              <MessageCodeBlock key={i} code={seg.content} />
            );
          }
          if (!seg.content) {
            return null;
          }
          // lists / quotes with links in them: the lines first, then the links inside each line (the
          // links first would split "1. [text](https://address)" from its number)
          if (
            !isConvoListItem &&
            /(^|\n)(>\s|[-*]\s|\d+\.\s)/.test(seg.content) &&
            linkify.test(seg.content)
          ) {
            return <span key={i}>{renderMarkdownBlocks(seg.content, false, isGroup, true)}</span>;
          }

          return (
            <Linkify
              key={i}
              text={seg.content}
              isGroup={isGroup}
              isConvoListItem={isConvoListItem}
              renderNonLink={({ key, text: nonLinkText, isConvoListItem }) => {
                return renderEmoji({
                  text: nonLinkText,
                  sizeClass,
                  key,
                  renderNonEmoji: params =>
                    renderNewLines({
                      ...params,
                      isGroup,
                      isConvoListItem,
                    }),
                  isGroup,
                });
              }}
            />
          );
        })}
      </span>
    </CodeLinksContext.Provider>
  );
};

type LinkifyProps = {
  text: string;
  renderNonLink: RenderTextCallbackType;
  isGroup: boolean;
  isConvoListItem?: boolean;
};

const SUPPORTED_PROTOCOLS = /^(http|https):/i;

const Linkify = (props: LinkifyProps): JSX.Element => {
  const { isGroup, isConvoListItem, renderNonLink } = props;
  // "[address](address)" (a link sent without its own text) shows as the address alone
  const text = props.text.replace(/\[(https?:\/\/[^\]\s]+)\]\(\1\)/gi, '$1');
  const results: Array<any> = [];
  let count = 1;
  const matchData = linkify.match(text) || [];
  let last = 0;
  const handleClick = useOpenLinkConfirm();

  const renderFormattedInner = (
    innerText: string,
    Wrapper: 'strong' | 'em' | 'del',
    key: number
  ) => {
    const innerMatches = linkify.match(innerText) || [];

    if (innerMatches.length === 0) {
      return (
        <Wrapper key={key}>
          {renderNonLink({ text: innerText, key, isGroup, isConvoListItem })}
        </Wrapper>
      );
    }

    const innerParts: Array<any> = [];
    let innerLast = 0;
    let innerCount = 0;

    innerMatches.forEach((m: { index: number; url: string; lastIndex: number; text: string }) => {
      if (innerLast < m.index) {
        const plainText = innerText.slice(innerLast, m.index);
        innerParts.push(
          renderNonLink({ text: plainText, key: innerCount++, isGroup, isConvoListItem })
        );
      }

      const isValidLink = SUPPORTED_PROTOCOLS.test(m.url) && !LinkPreviews.isLinkSneaky(m.url);
      if (isValidLink) {
        innerParts.push(
          <a key={innerCount++} href={m.url} onClick={(e: any) => handleClick(e, m.url)}>
            {m.text}
          </a>
        );
      } else {
        innerParts.push(
          renderNonLink({ text: m.text, key: innerCount++, isGroup, isConvoListItem })
        );
      }

      innerLast = m.lastIndex;
    });

    if (innerLast < innerText.length) {
      innerParts.push(
        renderNonLink({
          text: innerText.slice(innerLast),
          key: innerCount++,
          isGroup,
          isConvoListItem,
        })
      );
    }

    return <Wrapper key={key}>{innerParts}</Wrapper>;
  };

  if (matchData.length === 0) {
    return renderNonLink({ text, key: 0, isGroup });
  }
  matchData.forEach((match: { index: number; url: string; lastIndex: number; text: string }) => {
    let mText = match.text;
    let mUrl = match.url;
    let mLastIndex = match.lastIndex;

    if (last < match.index) {
      const textWithNoLink = text.slice(last, match.index);

      const boldMatch = textWithNoLink.match(/^(.*)\*([^*]*)$/);
      const italicMatch = textWithNoLink.match(/^(.*)_([^_]*)$/);
      const strikeMatch = textWithNoLink.match(/^(.*)~([^~]*)$/);

      while (mText.length > 0) {
        const lastChar = mText[mText.length - 1];
        if (lastChar === '*' && boldMatch) {
          mText = mText.slice(0, -1);
          mUrl = mUrl.slice(0, -1);
          mLastIndex--;
        } else if (lastChar === '_' && italicMatch) {
          mText = mText.slice(0, -1);
          mUrl = mUrl.slice(0, -1);
          mLastIndex--;
        } else if (lastChar === '~' && strikeMatch) {
          mText = mText.slice(0, -1);
          mUrl = mUrl.slice(0, -1);
          mLastIndex--;
        } else {
          break;
        }
      }

      const mdLinkMatch = textWithNoLink.match(/^(.*)\[([^\]]+)\]\($/);
      const orderedPrefix = textWithNoLink.match(/^([\s\S]*?\n|)((\d+)\.\s+)$/);
      const bulletPrefix = textWithNoLink.match(/^([\s\S]*?\n|)([-*]\s+)$/);

      const charAfter = mLastIndex < text.length ? text[mLastIndex] : '';

      if (mdLinkMatch && charAfter === ')') {
        // markers right before "[" that are closed again right after ")" format the link
        const LINK_WRAPPERS: Record<string, 'strong' | 'em' | 'del'> = {
          '*': 'strong',
          _: 'em',
          '~': 'del',
        };
        const wraps: Array<'strong' | 'em' | 'del'> = [];
        let textBefore = mdLinkMatch[1];
        const isValidTarget = SUPPORTED_PROTOCOLS.test(mUrl) && !LinkPreviews.isLinkSneaky(mUrl);
        while (isValidTarget && textBefore.length) {
          const mark = textBefore[textBefore.length - 1];
          const closeAt = mLastIndex + 1 + wraps.length;
          if (!LINK_WRAPPERS[mark] || text[closeAt] !== mark) {
            break;
          }
          wraps.push(LINK_WRAPPERS[mark]);
          textBefore = textBefore.slice(0, -1);
        }
        if (textBefore) {
          results.push(
            renderNonLink({ text: textBefore, isGroup, isConvoListItem, key: count++ })
          );
        }

        const linkText = mdLinkMatch[2];
        const isValidLink = SUPPORTED_PROTOCOLS.test(mUrl) && !LinkPreviews.isLinkSneaky(mUrl);

        if (isValidLink) {
          // a bold / italic / strike link (from the message box): *[text](https://address)*
          let link: JSX.Element = (
            <a key={count++} href={mUrl} onClick={(e: any) => handleClick(e, mUrl)}>
              {linkText}
            </a>
          );
          let end = mLastIndex + 1;
          if (wraps.length) {
            wraps.forEach(Wrapper => {
              link = <Wrapper key={count++}>{link}</Wrapper>;
            });
            end += wraps.length;
          }
          results.push(link);
          last = end;
          return;
        } else {
          results.push(
            renderNonLink({
              text: `[${linkText}](${mText})`,
              isGroup,
              isConvoListItem,
              key: count++,
            })
          );
        }

        last = mLastIndex + 1;
        return;
      }

      if (orderedPrefix) {
        if (orderedPrefix[1]) {
          results.push(
            renderNonLink({ text: orderedPrefix[1], isGroup, isConvoListItem, key: count++ })
          );
        }
        const num = orderedPrefix[3];
        results.push(
          <ol key={count++} start={parseInt(num, 10)} className="markdown-list">
            <li>
              <a href={mUrl} onClick={(e: any) => handleClick(e, mUrl)}>
                {mText}
              </a>
            </li>
          </ol>
        );
        last = mLastIndex;
        return;
      }

      if (bulletPrefix) {
        if (bulletPrefix[1]) {
          results.push(
            renderNonLink({ text: bulletPrefix[1], isGroup, isConvoListItem, key: count++ })
          );
        }
        results.push(
          <ul key={count++} className="markdown-list">
            <li>
              <a href={mUrl} onClick={(e: any) => handleClick(e, mUrl)}>
                {mText}
              </a>
            </li>
          </ul>
        );
        last = mLastIndex;
        return;
      }

      if (boldMatch && charAfter === '*') {
        if (boldMatch[1]) {
          results.push(
            renderNonLink({ text: boldMatch[1], isGroup, isConvoListItem, key: count++ })
          );
        }
        const innerBefore = boldMatch[2];
        const innerText = innerBefore + mText; // Use adjusted mText
        results.push(renderFormattedInner(innerText, 'strong', count++));
        last = mLastIndex + 1; // Use adjusted mLastIndex
        return;
      }

      if (italicMatch && charAfter === '_') {
        if (italicMatch[1]) {
          results.push(
            renderNonLink({ text: italicMatch[1], isGroup, isConvoListItem, key: count++ })
          );
        }
        const innerText = italicMatch[2] + mText;
        results.push(renderFormattedInner(innerText, 'em', count++));
        last = mLastIndex + 1;
        return;
      }

      if (strikeMatch && charAfter === '~') {
        if (strikeMatch[1]) {
          results.push(
            renderNonLink({ text: strikeMatch[1], isGroup, isConvoListItem, key: count++ })
          );
        }
        const innerText = strikeMatch[2] + mText;
        results.push(renderFormattedInner(innerText, 'del', count++));
        last = mLastIndex + 1;
        return;
      }

      results.push(renderNonLink({ text: textWithNoLink, isGroup, isConvoListItem, key: count++ }));
    }

    const isLink = SUPPORTED_PROTOCOLS.test(mUrl) && !LinkPreviews.isLinkSneaky(mUrl);

    if (isLink) {
      results.push(
        <a key={count++} href={mUrl} onClick={(e: any) => handleClick(e, mUrl)}>
          {mText}
        </a>
      );
    } else {
      results.push(renderNonLink({ text: mText, isGroup, isConvoListItem, key: count++ }));
    }

    last = mLastIndex;
  });

  if (last < text.length) {
    results.push(renderNonLink({ text: text.slice(last), isGroup, isConvoListItem, key: count++ }));
  }

  return <>{results}</>;
};

const isValidBoundary = (text: string, start: number, end: number) => {
  const before = start === 0 ? '' : text[start - 1];
  const after = end >= text.length ? '' : text[end];
  const isStartValid = start === 0 || /[^a-zA-Z0-9]/.test(before);
  const isEndValid = end === text.length || /[^a-zA-Z0-9]/.test(after);

  return isStartValid && isEndValid;
};

export const formatText = (
  text: string,
  isConvoListItem?: boolean,
  parentKey: string = 'root',
  isGroup: boolean = false
): (string | JSX.Element)[] => {
  const parts: (string | JSX.Element)[] = [];
  const regex = /(```(.*?)```|`(?!\s)([^`]*[^`\s])`|\*(?!\s)(.+?)(?<!\s)\*(?=[^a-zA-Z0-9]|$)|_(?!\s)(.+?)(?<!\s)_(?=[^a-zA-Z0-9]|$)|~(?!\s)(.+?)(?<!\s)~(?=[^a-zA-Z0-9]|$))/g;
  let lastIndex = 0;
  let match;

  const renderPlainText = (txt: string, key: string) => {
    // the word joiners (U+2060) sent next to formatting markers have done their job once the
    // markers are read - they're left out of the shown text, so they aren't copied with it
    const cleanTxt = txt
      .replace(/\\([*_\~`])/g, '$1')
      .replace(/\u00A0/g, ' ')
      .replace(/\u2060/g, '');
    return isGroup ? (
      <AddMentions
        key={key}
        text={cleanTxt}
        isGroup={isGroup}
        renderOther={({ text }) => <>{text}</>}
      />
    ) : (
      <span key={key}>{cleanTxt}</span>
    );
  };

  const renderInnerContent = (inner: string, key: string) => {
    const hasLink = linkify.test(inner);
    if (hasLink) {
      return (
        <Linkify
          key={key}
          text={inner}
          isGroup={isGroup}
          isConvoListItem={isConvoListItem}
          renderNonLink={({ text: nonLink }) => <>{nonLink}</>}
        />
      );
    }
    return formatText(inner, isConvoListItem, key, isGroup);
  };

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(
        renderPlainText(text.slice(lastIndex, match.index), `${parentKey}-txt-${lastIndex}`)
      );
    }

    const token = match[0];
    const start = match.index;
    const end = regex.lastIndex;
    const currentKey = `${parentKey}-${start}`;

    if (!isValidBoundary(text, start, end)) {
      parts.push(renderPlainText(token, `${currentKey}-invalid`));
      lastIndex = regex.lastIndex;
      continue;
    }

    if (token.startsWith('```')) {
      const inner = match[2];
      parts.push(
        inner && inner.trim() ? (
          <code key={currentKey} className="code-block">
            <CodeLinks text={codeWithNames(inner)} />
          </code>
        ) : (
          renderPlainText(token, `${currentKey}-empty`)
        )
      );
    } else if (token.startsWith('`')) {
      const inner = match[3];
      parts.push(
        inner && inner.trim() ? (
          <code key={currentKey} className="inline-code">
            <CodeLinks text={codeWithNames(inner)} />
          </code>
        ) : (
          renderPlainText(token, `${currentKey}-empty`)
        )
      );
    } else if (token.startsWith('*')) {
      const inner = match[4];
      parts.push(
        inner && inner.trim() ? (
          <strong key={currentKey}>{renderInnerContent(inner, currentKey)}</strong>
        ) : (
          renderPlainText(token, `${currentKey}-empty`)
        )
      );
    } else if (token.startsWith('_')) {
      const inner = match[5];
      parts.push(
        inner && inner.trim() ? (
          <em key={currentKey}>{renderInnerContent(inner, currentKey)}</em>
        ) : (
          renderPlainText(token, `${currentKey}-empty`)
        )
      );
    } else if (token.startsWith('~')) {
      const inner = match[6];
      parts.push(
        inner && inner.trim() ? (
          <del key={currentKey}>{renderInnerContent(inner, currentKey)}</del>
        ) : (
          renderPlainText(token, `${currentKey}-empty`)
        )
      );
    }

    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(renderPlainText(text.slice(lastIndex), `${parentKey}-txt-end`));
  }

  return parts;
};

export const renderMarkdownBlocks = (
  text: string,
  isConvoListItem?: boolean,
  isGroup: boolean = false,
  withLinks: boolean = false
): JSX.Element[] => {
  if (!text) return [];
  // a short preview (chat list, the reply over the message box): code blocks as inline code
  const source = isConvoListItem
    ? previewCodeBlocks(text)
        .replace(/```/g, '')
        .replace(/^\n+/, '')
    : text;
  const lines = isConvoListItem ? source.split('\n').slice(0, 3) : source.split('\n');
  // a line's text: its formats, and (in a message) its links
  const linkedText = (content: string, key: string) => (
    <Linkify
      key={key}
      text={content}
      isGroup={isGroup}
      renderNonLink={({ text: nonLink, key: partKey }) => (
        <React.Fragment key={partKey}>
          {formatText(nonLink, false, `${key}-${partKey}`, isGroup)}
        </React.Fragment>
      )}
    />
  );
  // code in the line ("- ```see https://...```") is cut out before the link finder, so a link
  // never splits the code (the code shows its own links, see CodeLinks)
  const CODE_IN_LINE = /(```[\s\S]*?```|`(?!\s)[^`]*[^`\s]`)/;
  const inline = (content: string, key: string, inConvoList = isConvoListItem) => {
    if (!withLinks || !linkify.test(content)) {
      return formatText(content, inConvoList, key, isGroup);
    }
    if (!CODE_IN_LINE.test(content)) {
      return linkedText(content, key);
    }
    return (
      <React.Fragment key={key}>
        {content.split(CODE_IN_LINE).map((part, n) => {
          if (!part) {
            return null;
          }
          const partKey = `${key}-c${n}`;
          return n % 2 === 1 ? (
            <React.Fragment key={partKey}>{formatText(part, false, partKey, isGroup)}</React.Fragment>
          ) : linkify.test(part) ? (
            linkedText(part, partKey)
          ) : (
            <React.Fragment key={partKey}>{formatText(part, false, partKey, isGroup)}</React.Fragment>
          );
        })}
      </React.Fragment>
    );
  };
  const blocks: JSX.Element[] = [];

  let currentListItems: JSX.Element[] = [];
  let currentListType: 'ul' | 'ol' | null = null;
  let listStartIndex = 1;

  let inCodeBlock = false;
  let codeBlockContent: string[] = [];

  // the lines of a quote in a row show as one quote with one bar down its side (like Slack)
  let currentQuoteLines: Array<string> = [];
  let quoteStartIndex = 0;
  const quoteLineMatch = (line: string) =>
    !/^>\s{2,}/.test(line) && (/^>\s$/.test(line) || /^>\s[^\s]/.test(line))
      ? line.match(/^>\s+(.*)/)
      : null;
  const pushPendingQuote = () => {
    if (!currentQuoteLines.length) {
      return;
    }
    const start = quoteStartIndex;
    blocks.push(
      <blockquote key={`quote-${start}`} className="markdown-quote">
        {currentQuoteLines.map((content, n) => (
          <React.Fragment key={`quote-${start}-${n}`}>
            {n > 0 && <br />}
            {content ? inline(content, `quote-${start}-${n}`, false) : null}
          </React.Fragment>
        ))}
      </blockquote>
    );
    currentQuoteLines = [];
  };

  const pushPendingList = () => {
    if (currentListItems.length > 0) {
      const ListTag = currentListType!;
      const props =
        currentListType === 'ol' && listStartIndex !== 1 ? { start: listStartIndex } : {};
      blocks.push(
        <ListTag key={`list-${blocks.length}`} {...props} className="markdown-list">
          {currentListItems}
        </ListTag>
      );
      currentListItems = [];
      currentListType = null;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmedLine = line.trim();
    if (!inCodeBlock && !quoteLineMatch(line)) {
      pushPendingQuote();
    }

    // ``` code block (when one reaches here - MessageBody cuts most out first): lines kept as typed
    if (inCodeBlock) {
      const closeIdx = line.indexOf('```');
      if (closeIdx === -1) {
        codeBlockContent.push(line);
        continue;
      }
      if (line.slice(0, closeIdx)) {
        codeBlockContent.push(line.slice(0, closeIdx));
      }
      blocks.push(<MessageCodeBlock key={`pre-${i}`} code={codeBlockContent.join('\n')} />);
      inCodeBlock = false;
      codeBlockContent = [];
      const after = line.slice(closeIdx + 3);
      if (after.trim()) {
        blocks.push(
          <React.Fragment key={`post-code-${i}`}>
            {formatText(after, false, `post-code-${i}`, isGroup)}
          </React.Fragment>
        );
      }
      continue;
    }
    if (trimmedLine.startsWith('```') && !isConvoListItem) {
      pushPendingList();
      const rest = line.slice(line.indexOf('```') + 3);
      const closeIdx = rest.indexOf('```');
      if (closeIdx !== -1 && rest.slice(0, closeIdx).trim()) {
        blocks.push(<MessageCodeBlock key={`pre-${i}`} code={rest.slice(0, closeIdx)} />);
        const after = rest.slice(closeIdx + 3);
        if (after.trim()) {
          blocks.push(
            <React.Fragment key={`post-code-${i}`}>
              {formatText(after, false, `post-code-${i}`, isGroup)}
            </React.Fragment>
          );
        }
      } else {
        inCodeBlock = true;
        if (rest.trim()) {
          codeBlockContent.push(rest);
        }
      }
      continue;
    }

    const earlyBulletMatch =
      !/^[-*]\s{2,}/.test(line) && (/^[-*]\s$/.test(line) || /^[-*]\s[^\s]/.test(line))
        ? line.match(/^[-*]\s+(.*)/)
        : null;
    const earlyNumberMatch =
      !/^\d+\.\s{2,}/.test(line) && (/^\d+\.\s$/.test(line) || /^\d+\.\s[^\s]/.test(line))
        ? line.match(/^(\d+)\.\s+(.*)/)
        : null;

    if (earlyBulletMatch) {
      if (currentListType === 'ol') pushPendingList();
      currentListType = 'ul';
      currentListItems.push(
        <li key={`li-${i}`}>
          {inline(earlyBulletMatch[1], `li-${i}`)}
        </li>
      );
      continue;
    }

    if (earlyNumberMatch) {
      if (currentListType === 'ul') pushPendingList();
      if (currentListItems.length === 0) listStartIndex = parseInt(earlyNumberMatch[1], 10);
      currentListType = 'ol';
      currentListItems.push(
        <li key={`li-${i}`}>
          {inline(earlyNumberMatch[2], `li-${i}`)}
        </li>
      );
      continue;
    }
    pushPendingList();

    const quoteMatch = quoteLineMatch(line);
    if (quoteMatch) {
      if (isConvoListItem) {
        // a short preview (chat list, the reply over the message box) names a quote once, not once
        // per line of it
        if (i === 0 || !quoteLineMatch(lines[i - 1])) {
          blocks.push(<span key={`quote-${i}`}> {window.i18n('quoteMessage')} </span>);
        }
        continue;
      }
      if (!currentQuoteLines.length) {
        quoteStartIndex = i;
      }
      currentQuoteLines.push(quoteMatch[1]);
      continue;
    }

    if (line === '') {
      blocks.push(<br key={`br-${i}`} />);
    } else {
      blocks.push(
        <React.Fragment key={`p-${i}`}>{inline(line, `p-${i}`, false)}</React.Fragment>
      );

      if (i < lines.length - 1) {
        const nextLine = lines[i + 1];
        const isNextLineBlock = /^```|^>\s|^[-*]\s|^\d+\.\s/.test(nextLine.trim());
        if (!isNextLineBlock) {
          blocks.push(<br key={`br-auto-${i}`} />);
        }
      }
    }
  }

  pushPendingQuote();
  pushPendingList();
  if (inCodeBlock && codeBlockContent.length > 0) {
    blocks.push(<MessageCodeBlock key="pre-end" code={codeBlockContent.join('\n')} />);
  }

  return blocks;
};
