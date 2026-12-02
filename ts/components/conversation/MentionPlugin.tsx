import {
  $getNearestNodeFromDOMNode,
  $getSelection,
  $isNodeSelection,
  $isRangeSelection,
  CLICK_COMMAND,
  COMMAND_PRIORITY_LOW,
  $isTextNode,
  TextNode,
  $getNodeByKey,
  $getRoot,
  $isElementNode,
  LexicalNode,
} from 'lexical';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { MentionNode } from './MentionNode';
import { $insertMention } from './composition/formatting/textFormatting';
import classNames from 'classnames';

export default function MentionPlugin({
  fetchUsers,
  renderSuggestion,
  containerRef,
  draft,
  isSelected,
}: {
  fetchUsers: (query: string) => Promise<any[]>;
  renderSuggestion: (user: any) => React.ReactNode;
  containerRef: React.RefObject<HTMLDivElement>;
  draft:string;
  // members already mentioned in the draft get the highlighted row + ticked box
  isSelected?: (user: any) => boolean;
}) {
  const [editor] = useLexicalComposerContext();
  const [results, setResults] = useState([]);
  const [show, setShow] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const dropdownRef = useRef<HTMLDivElement>(null);
  // After a pick the list stays open so more members can be ticked, until the user types,
  // moves the caret, clicks outside the list or presses Escape
  const pinnedRef = useRef(false);
  const MENTION_PICK_TAG = 'mention-pick';

  // A mention can be selected like text (like Slack): taken in by a selection (drag, Shift + arrows,
  // Cmd/Ctrl + A) it is highlighted in the selection colour, and a click on it selects it whole - typing
  // then replaces it and Backspace / Delete take it out
  useEffect(() => {
    let highlighted: Array<HTMLElement> = [];
    const removeHighlight = editor.registerUpdateListener(({ editorState }) => {
      const keys = editorState.read(() => {
        const selection = $getSelection();
        if ($isRangeSelection(selection) && !selection.isCollapsed()) {
          return selection
            .getNodes()
            .filter(node => node instanceof MentionNode)
            .map(node => node.getKey());
        }
        if ($isNodeSelection(selection)) {
          return selection
            .getNodes()
            .filter(node => node instanceof MentionNode)
            .map(node => node.getKey());
        }
        return [];
      });
      const next = keys
        .map(key => editor.getElementByKey(key))
        .filter((el): el is HTMLElement => !!el);
      highlighted.forEach(el => {
        if (!next.includes(el)) {
          el.classList.remove('mention-node--selected');
        }
      });
      next.forEach(el => el.classList.add('mention-node--selected'));
      highlighted = next;
    });
    const removeClick = editor.registerCommand(
      CLICK_COMMAND,
      (event: MouseEvent) => {
        const target = event.target as HTMLElement | null;
        const dom = target?.closest?.('.mention-node');
        if (!dom) {
          return false;
        }
        const node = $getNearestNodeFromDOMNode(dom);
        if (!(node instanceof MentionNode)) {
          return false;
        }
        const parent = node.getParent();
        if (!parent) {
          return false;
        }
        const index = node.getIndexWithinParent();
        parent.select(index, index + 1);
        return true;
      },
      COMMAND_PRIORITY_LOW
    );
    return () => {
      removeHighlight();
      removeClick();
      highlighted.forEach(el => el.classList.remove('mention-node--selected'));
    };
  }, [editor]);

  const updatePosition = () => {
    const container = containerRef.current;
    if (!container) return;

    // Line the list up with the whole input box, not the text area inside it
    const anchor = container.closest('.send-message-input') || container;
    const rect = anchor.getBoundingClientRect();

    const left = rect.left;
    const top = rect.top; 

    setPosition({
      top: top + window.scrollY,
      left: left + window.scrollX,
    });
  };

  useLayoutEffect(() => {
    if (show) {
      updatePosition();
    }
  }, [results, show]);

  // ✅ NEW: NodeTransform to instantly parse pasted pubkeys and serialized strings back into Mentions
  useEffect(() => {
    const removeTransform = editor.registerNodeTransform(TextNode, (node) => {
      // Ignore if it's already a MentionNode to prevent infinite formatting loops
      if (node.getType() === 'mention') return;

      const text = node.getTextContent();

      // 1. Check for serialized draft format (e.g., @ￒidￗdisplayￒ)
      const serializedMatch = text.match(/@ￒ(.*?)ￗ(.*?)ￒ/);
      if (serializedMatch) {
        const [fullMatch, id, display] = serializedMatch;
        const index = serializedMatch.index!;

        let targetNode = node;
        if (index > 0) {
          [, targetNode] = targetNode.splitText(index);
        }
        if (targetNode.getTextContent().length > fullMatch.length) {
          [targetNode] = targetNode.splitText(fullMatch.length);
        }
        targetNode.replace(new MentionNode(id, display));
        return;
      }

      // 2. Check for raw pubkey format (from message history copy/paste)
      const pubkeyMatch = text.match(/@([a-fA-F0-9]{64,})/);
      if (pubkeyMatch) {
        const fullMatch = pubkeyMatch[0];
        const pubKey = pubkeyMatch[1];
        const nodeKey = node.getKey();

        // Fetch all users async to resolve the pasted ID back to the display name
        fetchUsers('').then((users) => {
          const matchedUser = users.find((u: any) => u.id === pubKey);
          if (matchedUser) {
            editor.update(() => {
              const latestNode = $getNodeByKey(nodeKey);
              if ($isTextNode(latestNode) && latestNode.getType() !== 'mention') {
                const currentText = latestNode.getTextContent();
                const matchIdx = currentText.indexOf(fullMatch);
                
                if (matchIdx !== -1) {
                  let target = latestNode;
                  if (matchIdx > 0) {
                    [, target] = target.splitText(matchIdx);
                  }
                  if (target.getTextContent().length > fullMatch.length) {
                    [target] = target.splitText(fullMatch.length);
                  }
                  target.replace(new MentionNode(matchedUser.id, matchedUser.value));
                }
              }
            });
          }
        });
      }
    });

    return () => {
      removeTransform();
    };
  }, [editor, fetchUsers]);

  // ORIGINAL KEYSTROKE LISTENER
  useEffect(() => {
    return editor.registerUpdateListener(({ editorState, tags }) => {
      // our own insert / remove from the open list: keep it as it is
      if (tags.has(MENTION_PICK_TAG)) {
        return;
      }
      pinnedRef.current = false;
      editorState.read(() => {
        const selection = $getSelection();
        
        // ✅ FIX: If selection is lost, close the popup
        if (!$isRangeSelection(selection)) {
          setShow(false);
          return;
        }

        const node = selection.anchor.getNode();
        
        // ✅ FIX: When the '@' is deleted, the TextNode is destroyed. 
        // We must close the popup instead of just returning early.
        if (!$isTextNode(node)) {
          setShow(false);
          return;
        }

        // ✅ FIX: Slice the text up to the cursor offset. 
        // This makes it work perfectly even if you type mid-sentence.
        const textBeforeCursor = node.getTextContent().slice(0, selection.anchor.offset);
        const match = textBeforeCursor.match(/@(\w*)$/);

        if (match) {
          const query = match[1];

          // Prevent the dropdown from flashing open if we just pasted a raw pubkey
          if (/^[a-fA-F0-9]{64,}$/.test(query)) {
            setShow(false);
            return;
          }

          setShow(true);

          fetchUsers(query).then((res: any) => {
            setResults(res);

            requestAnimationFrame(() => {
              updatePosition(); 
            });
          });
          updatePosition();
        } else {
          setShow(false);
        }
      });
    });
  }, [editor, fetchUsers]);

  // Keep the list open with every member listed again after a pick
  const keepOpenAfterPick = () => {
    pinnedRef.current = true;
    void fetchUsers('').then((res: any) => {
      if (pinnedRef.current) {
        setResults(res);
      }
    });
  };

  useEffect(() => {
    if (!show) {
      return undefined;
    }
    const close = () => {
      pinnedRef.current = false;
      setShow(false);
    };
    const onMouseDown = (e: MouseEvent) => {
      if (pinnedRef.current && !dropdownRef.current?.contains(e.target as Node)) {
        close();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        close();
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [show]);

  const insertMention = (user: any) => {
    editor.update(() => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection)) return;

      const node = selection.anchor.getNode();

      // the "@..." typed before the caret goes
      if ($isTextNode(node)) {
        const offset = selection.anchor.offset;
        const text = node.getTextContent();
        const before = text.slice(0, offset).replace(/@\w*$/, '');
        node.setTextContent(before + text.slice(offset));
        node.select(before.length, before.length);
      }

      // with bold / italic / strike on at the caret, the mention takes them (see $insertMention)
      $insertMention(new MentionNode(user.id, user.value));
    }, { tag: MENTION_PICK_TAG });

    keepOpenAfterPick();
  };

  // Clicking a member that is already mentioned (ticked row) takes the mention out
  // again: every mention of that member is removed with the space typed after it, and so is the
  // "@..." that opened the list.
  const removeMention = (user: any) => {
    editor.update(() => {
      const selection = $getSelection();
      if ($isRangeSelection(selection)) {
        const node = selection.anchor.getNode();
        if ($isTextNode(node)) {
          const offset = selection.anchor.offset;
          const text = node.getTextContent();
          const before = text.slice(0, offset).replace(/@\w*$/, '');
          node.setTextContent(before + text.slice(offset));
          node.select(before.length, before.length);
        }
      }

      const mentions: Array<MentionNode> = [];
      const collect = (current: LexicalNode) => {
        if (current instanceof MentionNode) {
          if (current.getId() === user.id) {
            mentions.push(current);
          }
          return;
        }
        if ($isElementNode(current)) {
          current.getChildren().forEach(collect);
        }
      };
      collect($getRoot());

      mentions.forEach(mention => {
        const next = mention.getNextSibling();
        if ($isTextNode(next) && next.getTextContent().startsWith(' ')) {
          const rest = next.getTextContent().slice(1);
          if (rest) {
            next.setTextContent(rest);
          } else {
            next.remove();
          }
        }
        mention.remove();
      });

      const after = $getSelection();
      if (!$isRangeSelection(after) || !after.anchor.getNode().isAttached()) {
        $getRoot().selectEnd();
      }
    }, { tag: MENTION_PICK_TAG });

    keepOpenAfterPick();
  };

  if (!show || results.length === 0 || (draft.length === 0 && !pinnedRef.current)) return null;

  // rendered on <body>: inside the composer it shared the composer's stacking layer, so chat
  // items drawn above it (the group welcome notice, the date tag) covered the list
  return createPortal(
    <div
      ref={dropdownRef} 
      className="mention-dropdown"
      style={{
        position: 'fixed',
        top: position.top,
        left: position.left,
        width: 560,
        zIndex: 9999,
        transform: 'translateY(calc(-100% - 7px))',
      }}
      // Keep the caret in the input while ticking several members
      onMouseDown={e => e.preventDefault()}
    >
      {results.map((user: any) => (
        <div
          key={user.id}
          className={classNames('mention-item', isSelected?.(user) && 'mention-item--selected')}
          onClick={() => (isSelected?.(user) ? removeMention(user) : insertMention(user))}
        >
          {renderSuggestion(user)}
        </div>
      ))}
    </div>,
    document.body
  );
}