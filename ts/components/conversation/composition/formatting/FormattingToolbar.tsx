import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import classNames from 'classnames';
import ReactTooltip from 'react-tooltip';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  $getRoot,
  $getSelection,
  $isRangeSelection,
  $setSelection,
  BLUR_COMMAND,
  COMMAND_PRIORITY_HIGH,
  COMMAND_PRIORITY_LOW,
  FOCUS_COMMAND,
  FORMAT_TEXT_COMMAND,
  KEY_DOWN_COMMAND,
  KEY_SPACE_COMMAND,
  LexicalEditor,
  PASTE_COMMAND,
  RangeSelection,
  SELECTION_CHANGE_COMMAND,
  TextFormatType,
} from 'lexical';
import { mergeRegister } from '@lexical/utils';
import {
  $autoLinkTypedAddress,
  $getFormatState,
  $getSelectedPlainText,
  $insertLink,
  $removeLink,
  $toggleCodeBlock,
  $toggleInlineFormat,
  $toggleList,
  $toggleQuote,
  EMPTY_FORMAT_STATE,
  FormatState,
  InlineFormat,
  OPEN_LINK_DIALOG_COMMAND,
} from './textFormatting';
import { isPastedAddress } from './formatMarks';
import { highlightTypedAddresses } from './typedAddressHighlight';
import {
  FormatBulletedListIcon,
  FormatCodeBlockIcon,
  FormatInlineCodeIcon,
  FormatLinkIcon,
  FormatNumberedListIcon,
  FormatQuoteIcon,
} from './FormatIcons';

const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);

// Tooltips: the app's own (react-tooltip, shown after 0.5s, the BchatToolTip in the actions panel)
// instead of the native title, which Electron shows late or not at all. Buttons that appear after the
// tooltip layer was set up (the toolbar is shown by "Aa", the quick bar on a selection) have to be
// registered with it again whenever they mount.
const useTooltipRebuild = (active = true) => {
  useEffect(() => {
    if (active) {
      ReactTooltip.rebuild();
    }
  });
};
const tooltipProps = (text: string) => ({
  'data-tip': text,
  'data-place': 'top',
  'data-effect': 'solid',
});
const MOD = isMac ? 'Cmd' : 'Ctrl';
// macOS keyboards say Return
const RETURN_KEY = isMac ? 'Return' : 'Enter';
const withShortcut = (label: string, keys: string) => `${label} (${keys})`;

export const useFormatState = (editor: LexicalEditor | null): FormatState => {
  const [state, setState] = useState<FormatState>(EMPTY_FORMAT_STATE);
  useEffect(() => {
    if (!editor) {
      return undefined;
    }
    const read = () => editor.getEditorState().read(() => setState($getFormatState()));
    read();
    return mergeRegister(
      editor.registerUpdateListener(({ editorState }) =>
        editorState.read(() => setState($getFormatState()))
      ),
      editor.registerCommand(
        SELECTION_CHANGE_COMMAND,
        () => {
          setState($getFormatState());
          return false;
        },
        COMMAND_PRIORITY_LOW
      )
    );
  }, [editor]);
  return state;
};

/* ---------------------------------------------------------------------------------------------- */
/* buttons                                                                                         */
/* ---------------------------------------------------------------------------------------------- */

type FormatButtonProps = {
  title: string;
  active?: boolean;
  disabled?: boolean;
  className?: string;
  onClick: () => void;
  children: ReactNode;
};

const FormatButton = ({ title, active, disabled, className, onClick, children }: FormatButtonProps) => (
  <button
    type="button"
    {...tooltipProps(title)}
    aria-label={title}
    aria-pressed={!!active}
    disabled={disabled}
    className={classNames('composer-format-btn', className, active && 'is-active')}
    // keep the selection in the message box; the tooltip goes once the button is used
    onMouseDown={e => {
      e.preventDefault();
      ReactTooltip.hide();
    }}
    onClick={onClick}
  >
    {children}
  </button>
);

const InlineButtons = ({
  editor,
  state,
  withLink,
  withCode,
}: {
  editor: LexicalEditor;
  state: FormatState;
  withLink: boolean;
  withCode: boolean;
}) => {
  const { i18n } = window;
  const toggle = (format: InlineFormat) => editor.update(() => $toggleInlineFormat(format));
  // in a code block, or on a link (only the lists then, like Slack)
  const inCode = state.codeBlock || state.nearLink;
  return (
    <>
      <FormatButton
        title={withShortcut(i18n('formatBold'), `${MOD}+B`)}
        className="composer-format-btn--bold"
        active={state.bold}
        disabled={inCode}
        onClick={() => toggle('bold')}
      >
        B
      </FormatButton>
      <FormatButton
        title={withShortcut(i18n('formatItalic'), `${MOD}+I`)}
        className="composer-format-btn--italic"
        active={state.italic}
        disabled={inCode}
        onClick={() => toggle('italic')}
      >
        I
      </FormatButton>
      <FormatButton
        title={withShortcut(i18n('formatStrikethrough'), `${MOD}+Shift+X`)}
        className="composer-format-btn--strike"
        active={state.strikethrough}
        disabled={inCode}
        onClick={() => toggle('strikethrough')}
      >
        S
      </FormatButton>
      {withLink && (
        <FormatButton
          title={withShortcut(i18n('formatLink'), `${MOD}+Shift+U`)}
          active={state.link}
          disabled={inCode}
          onClick={() => editor.dispatchCommand(OPEN_LINK_DIALOG_COMMAND, undefined)}
        >
          <FormatLinkIcon />
        </FormatButton>
      )}
      {withCode && (
        <FormatButton
          title={withShortcut(i18n('formatInlineCode'), `${MOD}+Shift+C`)}
          active={state.code}
          disabled={inCode}
          onClick={() => toggle('code')}
        >
          <FormatInlineCodeIcon />
        </FormatButton>
      )}
    </>
  );
};

export const FormattingToolbar = ({ editor }: { editor: LexicalEditor | null }) => {
  const state = useFormatState(editor);
  useTooltipRebuild(!!editor);
  if (!editor) {
    return null;
  }
  const { i18n } = window;
  const inCode = state.codeBlock || state.nearLink;
  return (
    <div className="composer-format-toolbar" role="toolbar" aria-label={i18n('formatText')}>
      <InlineButtons editor={editor} state={state} withLink={false} withCode={false} />
      <span className="composer-format-divider" aria-hidden="true" />
      <FormatButton
        title={withShortcut(i18n('formatLink'), `${MOD}+Shift+U`)}
        active={state.link}
        disabled={inCode}
        onClick={() => editor.dispatchCommand(OPEN_LINK_DIALOG_COMMAND, undefined)}
      >
        <FormatLinkIcon />
      </FormatButton>
      <FormatButton
        title={withShortcut(i18n('formatNumberedList'), `${MOD}+Shift+7`)}
        active={state.number}
        onClick={() => editor.update(() => $toggleList(editor, 'number'))}
      >
        <FormatNumberedListIcon />
      </FormatButton>
      <FormatButton
        title={withShortcut(i18n('formatBulletedList'), `${MOD}+Shift+8`)}
        active={state.bullet}
        onClick={() => editor.update(() => $toggleList(editor, 'bullet'))}
      >
        <FormatBulletedListIcon />
      </FormatButton>
      <span className="composer-format-divider" aria-hidden="true" />
      <FormatButton
        title={withShortcut(i18n('formatQuote'), `${MOD}+Shift+9`)}
        active={state.quote}
        disabled={state.nearLink}
        onClick={() => editor.update(() => $toggleQuote())}
      >
        <FormatQuoteIcon />
      </FormatButton>
      <FormatButton
        title={withShortcut(i18n('formatInlineCode'), `${MOD}+Shift+C`)}
        active={state.code}
        disabled={inCode}
        onClick={() => editor.update(() => $toggleInlineFormat('code'))}
      >
        <FormatInlineCodeIcon />
      </FormatButton>
      <FormatButton
        title={withShortcut(i18n('formatCodeBlock'), `${MOD}+Alt+Shift+C`)}
        active={state.codeBlock}
        disabled={state.nearLink}
        onClick={() => editor.update(() => $toggleCodeBlock())}
      >
        <FormatCodeBlockIcon />
      </FormatButton>
    </div>
  );
};

export const FormattingToggle = ({ on, onClick }: { on: boolean; onClick: () => void }) => {
  useTooltipRebuild();
  return (
    <>
      <button
        type="button"
        className={classNames('composer-format-toggle', on && 'is-on')}
        {...tooltipProps(window.i18n('formatText'))}
        aria-label={window.i18n('formatText')}
        aria-pressed={on}
        onMouseDown={e => {
          e.preventDefault();
          ReactTooltip.hide();
        }}
        onClick={onClick}
      >
        Aa
      </button>
      <span className="composer-format-toggle-divider" aria-hidden="true" />
    </>
  );
};

/**
 * Under the message box while the formatting toolbar is open and a format is picked: "Shift + Return
 * to add a new line" - Return on macOS, Enter elsewhere; the keys in bold. Return / Enter sends, in a
 * code block too.
 */
export const CodeBlockHint = ({ editor }: { editor: LexicalEditor | null }) => {
  // shown once 3 characters or 3 spaces are typed, with the formatting toolbar open or closed - not
  // on an empty box (the hidden format marks and the caret holder of an empty format don't count)
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!editor) {
      return undefined;
    }
    const check = () =>
      editor.getEditorState().read(() => {
        const text = $getRoot()
          .getAllTextNodes()
          .filter(node => !/font-size:\s*0/.test(node.getStyle() || ''))
          .map(node => node.getTextContent())
          .join('');
        const characters = text.replace(/[\s\u200B]/g, '').length;
        const spaces = (text.match(/[ \u00A0]/g) || []).length;
        return characters >= 3 || spaces >= 3;
      });
    setReady(check());
    return editor.registerUpdateListener(() => setReady(check()));
  }, [editor]);
  if (!editor || !ready) {
    return null;
  }
  const keys = `Shift + ${RETURN_KEY}`;
  const [before, after] = window.i18n('newLineHint', [RETURN_KEY]).split(keys);
  return (
    <div className="composer-code-hint">
      {after === undefined ? (
        before
      ) : (
        <>
          {before}
          <strong>{keys}</strong>
          {after}
        </>
      )}
    </div>
  );
};

/* ---------------------------------------------------------------------------------------------- */
/* plugins (inside the LexicalComposer)                                                            */
/* ---------------------------------------------------------------------------------------------- */

/** Cmd/Ctrl+B / I go through the markers too; Cmd/Ctrl+U (underline) does nothing. */
export const FormattingShortcutsPlugin = () => {
  const [editor] = useLexicalComposerContext();
  useEffect(
    () =>
      mergeRegister(
        editor.registerCommand(
          FORMAT_TEXT_COMMAND,
          (format: TextFormatType) => {
            if (format === 'bold' || format === 'italic' || format === 'strikethrough' || format === 'code') {
              $toggleInlineFormat(format);
            }
            return true;
          },
          COMMAND_PRIORITY_HIGH
        ),
        // an address being typed shows as a link (green, underlined) before it becomes a chip
        editor.registerUpdateListener(() => highlightTypedAddresses(editor.getRootElement())),
        // a typed address becomes a link chip once a space is typed after it, as a pasted one
        editor.registerCommand(
          KEY_SPACE_COMMAND,
          (event: KeyboardEvent) => {
            if (event.ctrlKey || event.metaKey || event.altKey || !$autoLinkTypedAddress()) {
              return false;
            }
            event.preventDefault();
            return true;
          },
          COMMAND_PRIORITY_HIGH
        ),
        // a pasted address becomes a link chip (like Slack)
        editor.registerCommand(
          PASTE_COMMAND,
          (event: ClipboardEvent | KeyboardEvent | InputEvent) => {
            const data = (event as ClipboardEvent).clipboardData;
            const text = data?.getData('text/plain') || '';
            if (!data || data.files.length > 0 || !isPastedAddress(text)) {
              return false;
            }
            const selection = $getSelection();
            const state = $getFormatState();
            if (!$isRangeSelection(selection) || state.codeBlock) {
              return false;
            }
            event.preventDefault();
            // in inline code the address goes in as code text (no link chip), like Slack
            if (state.code) {
              selection.insertText(text.trim());
              return true;
            }
            $insertLink(null, '', text.trim());
            return true;
          },
          COMMAND_PRIORITY_HIGH
        ),
        editor.registerCommand(
          KEY_DOWN_COMMAND,
          (event: KeyboardEvent) => {
            const mod = isMac ? event.metaKey : event.ctrlKey;
            if (!mod || !event.shiftKey) {
              return false;
            }
            const run = (fn: () => void) => {
              event.preventDefault();
              fn();
              return true;
            };
            switch (event.code) {
              case 'KeyX':
                return run(() => $toggleInlineFormat('strikethrough'));
              case 'KeyU':
                // after the browser's pending selection change, so the popover gets the whole selection
                return run(() =>
                  setTimeout(() => editor.dispatchCommand(OPEN_LINK_DIALOG_COMMAND, undefined), 0)
                );
              case 'Digit7':
                return run(() => $toggleList(editor, 'number'));
              case 'Digit8':
                return run(() => $toggleList(editor, 'bullet'));
              case 'Digit9':
                return run(() => $toggleQuote());
              case 'KeyC':
                return run(() =>
                  event.altKey ? $toggleCodeBlock() : $toggleInlineFormat('code')
                );
              default:
                return false;
            }
          },
          COMMAND_PRIORITY_HIGH
        )
      ),
    [editor]
  );
  return null;
};

export const QuickFormatBarPlugin = ({ disabled }: { disabled: boolean }) => {
  const [editor] = useLexicalComposerContext();
  const state = useFormatState(editor);
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const [focused, setFocused] = useState(false);

  const measure = useCallback(() => {
    const root = editor.getRootElement();
    const domSelection = window.getSelection();
    if (!root || !domSelection || domSelection.rangeCount === 0 || domSelection.isCollapsed) {
      setPosition(null);
      return;
    }
    const range = domSelection.getRangeAt(0);
    if (!root.contains(range.commonAncestorContainer)) {
      setPosition(null);
      return;
    }
    const rect = range.getBoundingClientRect();
    setPosition({ left: rect.left + rect.width / 2, top: rect.top });
  }, [editor]);

  useEffect(
    () =>
      mergeRegister(
        editor.registerUpdateListener(() => measure()),
        editor.registerCommand(
          FOCUS_COMMAND,
          () => {
            setFocused(true);
            return false;
          },
          COMMAND_PRIORITY_LOW
        ),
        editor.registerCommand(
          BLUR_COMMAND,
          () => {
            setFocused(false);
            return false;
          },
          COMMAND_PRIORITY_LOW
        )
      ),
    [editor, measure]
  );

  const visible = !(disabled || !focused || !position || !state.hasSelection || state.codeBlock);
  useTooltipRebuild(visible);
  if (!visible) {
    return null;
  }
  return createPortal(
    <div
      className="quick-format-bar"
      style={{ left: position.left, top: position.top }}
      onMouseDown={e => e.preventDefault()}
    >
      <InlineButtons editor={editor} state={state} withLink={true} withCode={true} />
    </div>,
    document.body
  );
};

export const LinkDialogPlugin = () => {
  const [editor] = useLexicalComposerContext();
  const [dialog, setDialog] = useState<{
    saved: RangeSelection | null;
    text: string;
    url: string;
    left: number;
    bottom: number;
  } | null>(null);
  const urlRef = useRef<HTMLInputElement>(null);
  const textRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(
    () =>
      editor.registerCommand(
        OPEN_LINK_DIALOG_COMMAND,
        () => {
          const state = $getFormatState();
          if (state.codeBlock) {
            return true;
          }
          if (state.link) {
            $removeLink(); // the link button on a link takes the link off
            return true;
          }
          const selection = $getSelection();
          const saved = $isRangeSelection(selection) ? selection.clone() : null;
          const composer = editor.getRootElement()?.closest('.send-message-input');
          const box = composer?.getBoundingClientRect();
          setDialog({
            saved,
            text: $getSelectedPlainText(),
            url: '',
            left: box ? Math.max(12, box.left + 100) : 120,
            bottom: box ? window.innerHeight - box.top + 12 : 120,
          });
          return true;
        },
        COMMAND_PRIORITY_LOW
      ),
    [editor]
  );

  useLayoutEffect(() => {
    if (dialog) {
      (dialog.text ? urlRef : textRef).current?.focus();
    }
    // focus once, when it opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!dialog]);

  const close = useCallback(
    (restore: boolean) => {
      const saved = dialog?.saved;
      setDialog(null);
      editor.focus();
      if (restore && saved) {
        editor.update(() => {
          $setSelection(saved.clone());
        });
      }
    },
    [dialog, editor]
  );

  useEffect(() => {
    if (!dialog) {
      return undefined;
    }
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        close(true);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [dialog, close]);

  if (!dialog) {
    return null;
  }
  const { i18n } = window;
  const canSave = dialog.url.trim().length > 0;
  const save = () => {
    if (!canSave) {
      return;
    }
    const { saved, text, url } = dialog;
    setDialog(null);
    editor.focus();
    editor.update(() => $insertLink(saved, text, url));
  };

  return createPortal(
    <div
      ref={boxRef}
      className="link-popover"
      role="dialog"
      aria-label={i18n('addLink')}
      style={{ left: dialog.left, bottom: dialog.bottom }}
      onKeyDown={e => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          close(true);
        } else if (e.key === 'Enter') {
          e.preventDefault();
          save();
        }
      }}
    >
      <div className="link-popover__title">{i18n('addLink')}</div>
      <div className="link-popover__fields">
        <label className="link-popover__field">
          <span className="link-popover__label">{i18n('linkTextLabel')}</span>
          <input
            ref={textRef}
            className="link-popover__input"
            value={dialog.text}
            spellCheck={false}
            onChange={e => setDialog({ ...dialog, text: e.target.value })}
          />
        </label>
        <label className="link-popover__field link-popover__field--url">
          <span className="link-popover__label">{i18n('linkUrlLabel')}</span>
          <input
            ref={urlRef}
            className="link-popover__input"
            value={dialog.url}
            spellCheck={false}
            onChange={e => setDialog({ ...dialog, url: e.target.value })}
          />
        </label>
      </div>
      <div className="link-popover__actions">
        <button type="button" className="link-popover__cancel" onClick={() => close(true)}>
          {i18n('cancel')}
        </button>
        <button type="button" className="link-popover__save" disabled={!canSave} onClick={save}>
          {i18n('save')}
        </button>
      </div>
    </div>,
    document.body
  );
};
