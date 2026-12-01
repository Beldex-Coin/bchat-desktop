import { BchatIcon } from '../../../icon';

// Replies to a code message (Figma "Reply Code type message": dark 6731:1411, white 6731:5536): the
// quote shows the code itself - its first two lines with their numbers, a "</> CODE" chip and
// "+N more lines" - in place of the message text (and without the code card's Copy button).

const SHOWN_LINES = 2;

/** The lines of a message's (first) ``` code block, or null when it has none. */
export const getQuotedCode = (text?: string | null): Array<string> | null => {
  if (!text) {
    return null;
  }
  const match = text.match(/```\n?([\s\S]*?)\n?```/);
  if (!match || !match[1].trim()) {
    return null;
  }
  return match[1].replace(/\n+$/, '').split('\n');
};

export const QuotedCodeLines = ({ lines }: { lines: Array<string> }) => (
  <div className="quoted-code__lines">
    {lines.slice(0, SHOWN_LINES).map((line, i) => (
      <div className="quoted-code__line" key={i}>
        <span className="quoted-code__no">{i + 1}</span>
        <span className="quoted-code__text">{line || ' '}</span>
      </div>
    ))}
  </div>
);

/** "</> CODE", with the number of lines in the message box's reply preview ("CODE · 4 LINES"). */
export const QuotedCodeChip = ({ lineCount }: { lineCount?: number }) => (
  <span className="quoted-code__chip">
    <BchatIcon iconType="codeTag" iconSize={12} iconColor="currentColor" />
    <span>
      {window.i18n('codeBlockLabel')}
      {lineCount ? ` · ${window.i18n('codeLineCount', [String(lineCount)])}` : ''}
    </span>
  </span>
);

export const QuotedCodeMore = ({ lines }: { lines: Array<string> }) =>
  lines.length > SHOWN_LINES ? (
    <span className="quoted-code__more">
      {window.i18n('codeMoreLines', [String(lines.length - SHOWN_LINES)])}
    </span>
  ) : null;
