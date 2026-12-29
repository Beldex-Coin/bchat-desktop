import {
  $getFormatState,
  $toggleCodeBlock,
  $toggleInlineFormat,
  $toggleList,
  $toggleQuote,
} from './formatting/textFormatting';
import React from 'react';
import _, { debounce, isEmpty } from 'lodash';

import * as MIME from '../../../types/MIME';

import { BchatEmojiPanel, StyledEmojiPanel } from '../BchatEmojiPanel';
import { BchatRecording } from '../BchatRecording';

import {
  getPreview,
  LINK_PREVIEW_TIMEOUT,
  BchatStagedLinkPreview,
} from '../BchatStagedLinkPreview';
import { AbortController } from 'abort-controller';
import { BchatQuotedMessageComposition } from '../BchatQuotedMessageComposition';
import autoBind from 'auto-bind';
import { getMediaPermissionsSettings } from '../../settings/BchatSettings';
import {
  getDraftForConversation,
  getEditorStateForConversation,
  getLastFormats,
  isFormattingToolbarShown,
  setLastFormats,
  setFormattingToolbarShown,
  updateDraftForConversation,
  updateEditorStateForConversation,
} from '../BchatConversationDrafts';
import {
  AddStagedAttachmentButton,
  SendMessageButton,
  StartRecordingButton,
  ToggleEmojiButton,
} from './CompositionButtons';
import { AttachmentType } from '../../../types/Attachment';
import { connect } from 'react-redux';
import {
  showLinkSharingConfirmationModalDialog,
  unblockConvoWithConfirm,
  clearChatByConvoIdWithConfirmation,
} from '../../../interactions/conversationInteractions';
import { getConversationController } from '../../../bchat/conversations';
import { ToastUtils } from '../../../bchat/utils';
import {
  closeRightPanel,
  closeShareContact,
  openShareContact,
  ReduxConversationType,
} from '../../../state/ducks/conversations';
import { removeAllStagedAttachmentsInConversation } from '../../../state/ducks/stagedAttachments';
import { StateType } from '../../../state/reducer';
import {
  getIsSelectedNoteToSelf,
  getIsTypingEnabled,
  getMentionsInput,
  getQuotedMessage,
  getSelectedConversation,
  getSelectedConversationKey,
} from '../../../state/selectors/conversations';
import { AttachmentUtil } from '../../../util';
import { Flex } from '../../basic/Flex';
import { StagedAttachmentList } from '../StagedAttachmentList';
import { StagedAttachmentPreview } from '../StagedAttachmentPreview';
import { createPortal } from 'react-dom';
import { isImageTypeSupported, isVideoTypeSupported } from '../../../util/GoogleChrome';
import { processNewAttachment } from '../../../types/MessageAttachment';
import {
  StagedAttachmentImportedType,
  StagedPreviewImportedType,
} from '../../../util/attachmentsUtil';
import { cleanMentions, isMentionedInDraft, renderUserMentionRow } from './UserMentions';
// import { renderEmojiQuickResultRow, searchEmojiForQuery } from './EmojiQuickResult';
import { LinkPreviews } from '../../../util/linkPreviews';
import {
  updateConfirmModal,
  // updateShareContactModal,
} from '../../../state/ducks/modalDialog';
import { BchatButton, BchatButtonColor, BchatButtonType } from '../../basic/BchatButton';
import classNames from 'classnames';
// import MicrophoneIcon from '../../icon/MicrophoneIcon';
import { SpacerLG, SpacerSM } from '../../basic/Text';
import styled from 'styled-components';

// import { BaseEmoji } from 'emoji-mart';
// import { nativeEmojiData } from '../../../util/emoji';
import { FixedBaseEmoji } from '../../../types/Reaction';
import { updateIsCurrentlyRecording } from '../../../state/ducks/userConfig';
import MediaFileIcon from '../../icon/MediaFileIcon';
import ContactsIcon from '../../icon/ContactsIcon';

import { LexicalComposer } from '@lexical/react/LexicalComposer';
import { RichTextPlugin } from '@lexical/react/LexicalRichTextPlugin';
import { ContentEditable } from '@lexical/react/LexicalContentEditable';
import { HistoryPlugin } from '@lexical/react/LexicalHistoryPlugin';
import { OnChangePlugin } from '@lexical/react/LexicalOnChangePlugin';

import { LexicalErrorBoundary } from '@lexical/react/LexicalErrorBoundary';

import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { useEffect } from 'react';
import {
  $getSelection,
  $isRangeSelection,
  $createTextNode,
  $getRoot,
  LexicalNode,
  $isTextNode,
  $isElementNode,
  ElementNode,
  TextFormatType,
  TextNode,
  $createParagraphNode,
  $isParagraphNode,
  $isLineBreakNode,
  // COMMAND_PRIORITY_HIGH,
  // KEY_BACKSPACE_COMMAND,
  // $applyNodeReplacement,
} from 'lexical';
import { ListNode, ListItemNode, $isListNode, $isListItemNode } from '@lexical/list';
import { $isQuoteNode, QuoteNode } from '@lexical/rich-text';
import { ComposerPlaceholder } from './formatting/ComposerPlaceholder';
import { ListPlugin } from '@lexical/react/LexicalListPlugin';
import MentionPlugin from '../MentionPlugin';
import { MentionNode } from '../MentionNode';
import TextFormatingPlugin, { CodeBlockNode } from '../TextFormatingPlugin';
import {
  CodeBlockHint,
  FormattingShortcutsPlugin,
  FormattingToggle,
  FormattingToolbar,
  LinkDialogPlugin,
  QuickFormatBarPlugin,
} from './formatting/FormattingToolbar';
import {
  $isLinkTextNode,
  isHiddenMarker,
  serializeFormattedLink,
  stripZeroWidth,
} from './formatting/formatMarks';
import MicrophoneAccessIcon from '../../icon/MicrophoneAccessIcon';
import AttachmentPermissionIcon from '../../icon/AttachmentPermissionIcon';
import { Storage } from '../../../util/storage';

/** set once the user allowed attachments to reach their files (asked the first time only) */
const ATTACHMENT_PERMISSION_KEY = 'attachment-permission-granted';
import { ensureCanSendInClosedGroup } from '../../../receiver/closedGroups';

export interface ReplyingToMessageProps {
  convoId: string;
  id: string;
  author: string;
  timestamp: number;
  text?: string;
  attachments?: Array<any>;
  direction: 'incoming' | 'outgoing';
}

export type StagedLinkPreviewImage = {
  data: ArrayBuffer;
  size: number;
  width: number;
  height: number;
  contentType: string;
};

export interface StagedLinkPreviewData {
  isLoaded: boolean;
  title: string | null;
  url: string | null;
  domain: string | null;
  image?: StagedLinkPreviewImage;
}

export interface StagedAttachmentType extends AttachmentType {
  file: File;
  path?: string; // a bit hacky, but this is the only way to make our sending audio message be playable, this must be used only for those message
}

export type SendMessageType = {
  body: string;
  attachments: Array<StagedAttachmentImportedType> | undefined;
  quote: any | undefined;
  preview: any | undefined;
  groupInvitation: { url: string | undefined; name: string } | undefined;
  payment?: {
    amount: string;
    txnId: string;
  };
  sharedContact?: {
    address: string;
    name: string;
  };
};

interface Props {
  sendMessage: (msg: SendMessageType) => void;
  selectedConversationKey?: string;
  selectedConversation: ReduxConversationType | undefined;
  typingEnabled: boolean;
  isMe: boolean;
  quotedMessageProps?: ReplyingToMessageProps;
  stagedAttachments: Array<StagedAttachmentType>;
  onChoseAttachments: (newAttachments: Array<File>) => void;
}

interface State {
  showRecordingView: boolean;
  draft: string;
  showEmojiPanel: boolean;
  ignoredLink?: string; // set the ignored url when users closed the link preview
  stagedLinkPreview?: StagedLinkPreviewData;
  showCaptionEditor?: AttachmentType;
  selectionMenuIsVisble: boolean;
  items: any;
  showFormatting?: boolean;
  formatEditor?: any;
}

const getDefaultState = (newConvoId?: string) => {
  return {
    draft: getDraftForConversation(newConvoId),
    showRecordingView: false,
    showEmojiPanel: false,
    ignoredLink: undefined,
    stagedLinkPreview: undefined,
    showCaptionEditor: undefined,
    selectionMenuIsVisble: false,
    items: {},
  };
};

const StyledEmojiPanelContainer = styled.div`
  ${StyledEmojiPanel} {
    position: absolute;
    bottom: 68px;
    inset-inline-end: 0px;
  }
`;

class CompositionBoxInner extends React.Component<Props, State> {
  private readonly fileInput: React.RefObject<HTMLInputElement>;
  private readonly emojiPanel: React.RefObject<HTMLDivElement>;
  private readonly emojiPanelButton: any;
  private linkPreviewAbortController?: AbortController;
  private container: HTMLDivElement | null;
  // private lastBumpTypingMessageLength: number = 0;
  private editorRef: any = null;
  public containerRef: React.RefObject<HTMLDivElement>;

  constructor(props: Props) {
    super(props);
    this.state = {
      ...getDefaultState(props.selectedConversationKey),
      showFormatting: isFormattingToolbarShown(),
    };

    this.fileInput = React.createRef();

    this.container = null;
    // Emojis
    this.emojiPanel = React.createRef();
    this.emojiPanelButton = React.createRef();
    this.containerRef = React.createRef();
    autoBind(this);
    this.toggleEmojiPanel = debounce(this.toggleEmojiPanel.bind(this), 100);
  }

  public componentDidMount() {
    this.focusWhenReady();

    const div = this.container;
    div?.addEventListener('paste', this.handlePaste);
  }

  public componentWillUnmount() {
    if (this.focusTimer) {
      clearTimeout(this.focusTimer);
    }
    this.linkPreviewAbortController?.abort();
    this.linkPreviewAbortController = undefined;

    const div = this.container;
    div?.removeEventListener('paste', this.handlePaste);
  }

  public componentDidUpdate(prevProps: Props) {
    const convoChanged = prevProps.selectedConversationKey !== this.props.selectedConversationKey;
    // Conversation switched
    if (convoChanged) {
      const newDraft = getDraftForConversation(this.props.selectedConversationKey);
      this.setState(
        {
          ...getDefaultState(this.props.selectedConversationKey),
          draft: newDraft || '',
        },
        () => {
          // the new chat's message box as it was left
          this.restoreDraft();
          // then the caret into it, at the end of the draft
          this.focusWhenReady();
        }
      );

      return; // stop here
    }

    // attachments change
    if (this.props.stagedAttachments?.length !== prevProps.stagedAttachments?.length) {
      this.focusCompositionBox();
    }

    // reply change
    if (!_.isEqual(prevProps.quotedMessageProps, this.props.quotedMessageProps)) {
      this.focusCompositionBox();
    }
  }
  // a member already mentioned in the box (ticked in the @ list, picking them again takes the mention
  // out) - read from the box itself: in a code block the draft has the mention as plain text
  private isMentionedInBox(pubkey: string): boolean {
    const editor = this.editorRef;
    if (!editor) {
      return isMentionedInDraft(this.state.draft, pubkey);
    }
    return editor.getEditorState().read(() => {
      const has = (node: LexicalNode): boolean => {
        if ($isMentionNode(node)) {
          return node.getId() === pubkey;
        }
        return $isElementNode(node) && node.getChildren().some(has);
      };
      return has($getRoot());
    });
  }

  // the message box as it was left in this chat (formats on, lists, a code block...), else its text
  private restoredKey?: string;
  private restoreDraft() {
    const editor = this.editorRef;
    const key = this.props.selectedConversationKey;
    if (!editor) {
      return;
    }
    this.restoredKey = key;
    // nothing typed in this chat yet: an empty box with the formats on from the box last used
    if (!stripZeroWidth(getDraftForConversation(key)).trim()) {
      const formats = getLastFormats();
      editor.update(() => {
        const root = $getRoot();
        root.clear();
        const paragraph = $createParagraphNode();
        root.append(paragraph);
        paragraph.select();
        if (formats.codeBlock) {
          $toggleCodeBlock();
          return;
        }
        if (formats.quote) {
          $toggleQuote();
        } else if (formats.number || formats.bullet) {
          $toggleList(editor, formats.number ? 'number' : 'bullet');
        }
        if (formats.code) {
          $toggleInlineFormat('code');
          return;
        }
        (['bold', 'italic', 'strikethrough'] as const).forEach(format => {
          if (formats[format]) {
            $toggleInlineFormat(format);
          }
        });
      });
      return;
    }
    const saved = getEditorStateForConversation(key);
    if (saved) {
      try {
        editor.setEditorState(editor.parseEditorState(saved));
        editor.update(() => $selectDraftEnd());
        return;
      } catch (e) {
        window.log?.warn('restoring the message box failed', e);
      }
    }
    this.updateLexicalFromDraft(getDraftForConversation(key));
  }

  updateLexicalFromDraft = (draft: string) => {
    if (!this.editorRef) return;
    const cleanDraft = draft.replace(/\n+$/, '');
    this.editorRef.update(() => {
      const root = $getRoot();
      root.clear();

      const paragraph = $createParagraphNode();
      root.append(paragraph);

      if (!cleanDraft) {
        paragraph.selectEnd();
        return;
      }

      // Split text + mentions
      const parts = cleanDraft.split(/(@ￒ.*?ￗ.*?ￒ)/g);

      parts.forEach(part => {
        const match = part.match(/@ￒ(.*?)ￗ(.*?)ￒ/);

        if (match) {
          const [, id, display] = match;

          //  Create MentionNode
          const mentionNode = new MentionNode(id, display);
          paragraph.append(mentionNode);
        } else if (part) {
          // Normal text
          paragraph.append($createTextNode(part));
        }
      });

      paragraph.selectEnd();
    });
  };

  public render() {
    return (
      <Flex flexDirection="column">
        {/* {this.renderStagedLinkPreview()} */}
        {/* {this.renderAttachmentsStaged()} */}
        <div className="composition-container">{this.renderCompositionView()}</div>
      </Flex>
    );
  }

  private handleClick(e: any) {
    if (
      (this.emojiPanel?.current && this.emojiPanel.current.contains(e.target)) ||
      (this.emojiPanelButton?.current && this.emojiPanelButton.current.contains(e.target))
    ) {
      return;
    }

    this.hideEmojiPanel();
  }

  private handlePaste(e: ClipboardEvent) {
    if (!e.clipboardData) {
      return;
    }
    const { items } = e.clipboardData;
    let imgBlob = null;
    // eslint-disable-next-line no-restricted-syntax
    for (const item of items as any) {
      const pasteType = item.type.split('/')[0];
      if (pasteType === 'image') {
        imgBlob = item.getAsFile();
      }

      switch (pasteType) {
        case 'image':
          imgBlob = item.getAsFile();
          break;
        case 'text':
          void showLinkSharingConfirmationModalDialog(e);
          break;
        default:
      }
    }
    if (imgBlob !== null) {
      const file = imgBlob;
      window?.log?.info('Adding attachment from clipboard', file);
      this.props.onChoseAttachments([file]);

      e.preventDefault();
      e.stopPropagation();
    }
  }

  private showEmojiPanel() {
    document.addEventListener('mousedown', this.handleClick, false);

    // one composer menu at a time: opening the emoji panel closes the attach menu
    this.setState({
      showEmojiPanel: true,
      selectionMenuIsVisble: false,
    });
  }

  private hideEmojiPanel() {
    document.removeEventListener('mousedown', this.handleClick, false);

    this.setState({
      showEmojiPanel: false,
    });
  }

  private toggleEmojiPanel() {
    if (this.state.showEmojiPanel) {
      this.hideEmojiPanel();
    } else {
      this.showEmojiPanel();
    }
  }

  private renderRecordingView() {
    return (
      <BchatRecording
        attachmentButton={this.renderAttachmentMenu()}
        sendVoiceMessage={this.sendVoiceMessage}
        onLoadVoiceNoteView={() => void this.onLoadVoiceNoteView()}
        onExitVoiceNoteView={this.onExitVoiceNoteView}
      />
    );
  }
  private sendButton() {
    return (
      <>
        <SendMessageButton name="Send" onClick={() => this.onSendMessage()} />
      </>
    );
  }

  deleteContact() {
    const convoId: any = this.props.selectedConversationKey;
    window?.inboxStore?.dispatch(
      updateConfirmModal({
        title: window.i18n('editMenuDeleteContact'),
        message:window.i18n('permanentlyDelete...'),
        onClickClose: () => window?.inboxStore?.dispatch(updateConfirmModal(null)),
        onClickOk: async () => {
          await getConversationController().deleteContact(convoId);
          ToastUtils.pushToastSuccess('', window.i18n('deleteContactSuccessMessage'));
        },
        okText: window.i18n('delete'),
        okTheme: BchatButtonColor.Danger,
      })
    );
  }

  private renderBlockedContactBottoms() {
    const convoId: any = this.props.selectedConversationKey;
    return (
      <Flex
        container={true}
        justifyContent="center"
        alignItems="center"
        height="90px"
        className="blocked-contact-actions"
      >
        <BchatButton
          buttonType={BchatButtonType.Brand}
          buttonColor={BchatButtonColor.Danger}
          text={window.i18n('clearChat')}
          onClick={() =>
            clearChatByConvoIdWithConfirmation(convoId)
          }
        />
        <SpacerLG />
        <BchatButton
          buttonType={BchatButtonType.Brand}
          buttonColor={BchatButtonColor.Primary}
          text={window.i18n('unblockContact')}
          onClick={() => {
            this.setState(getDefaultState());
            unblockConvoWithConfirm(convoId);
          }}
        />
      </Flex>
    );
  }
  private renderLeavedGroupBottoms() {
    return (
      <Flex container={true} justifyContent="center" alignItems="center" height="90px">
        <div className="leaved-scrt-grp-message-container">
          {window.i18n('warnNoLongerParticipate')}
        </div>
      </Flex>
    );
  }
  private renderAttachmentMenu() {
    const { selectionMenuIsVisble } = this.state;
    return (
              <div
                className={classNames(`attachment-wrapper ${selectionMenuIsVisble && 'seleted'}`)}
              >
                {selectionMenuIsVisble && (
                  <div
                    className="selection-box"
                    onMouseLeave={() => this.setState({ selectionMenuIsVisble: false })}
                  >
                    <Flex
                      container={true}
                      padding="15px"
                      className="content-Wrapper"
                      alignItems="center"
                      onClick={this.onChooseAttachment}
                    >
                      <MediaFileIcon mono={true} />
                      <span>{window.i18n('mediaFiles')}</span>
                    </Flex>
                    <SpacerSM />
                    <Flex
                      container={true}
                      padding="15px"
                      className="content-Wrapper"
                      alignItems="center"
                      onClick={this.onChooseContacts}
                    >
                      <ContactsIcon mono={true} />
                      <span>{window.i18n('contactsHeader')}</span>
                    </Flex>
                  </div>
                )}
                <AddStagedAttachmentButton
                  onClick={() => {
                    // one composer menu at a time: opening the attach menu closes the emoji panel
                    if (this.state.showEmojiPanel) {
                      this.hideEmojiPanel();
                    }
                    this.setState({ selectionMenuIsVisble: true });
                  }}
                />
              </div>
    );
  }

  private renderCompositionView() {
    const { showEmojiPanel } = this.state;
    const { typingEnabled, stagedAttachments } = this.props;

    const { selectedConversation } = this.props;
    const { draft } = this.state;

    const leftTheGroup = selectedConversation?.isGroup && selectedConversation?.left;
    return (
      <>
        {leftTheGroup ? (
          this.renderLeavedGroupBottoms()
        ) : selectedConversation?.isBlocked ? (
          this.renderBlockedContactBottoms()
        ) : (
          <>
            <input
              className="hidden"
              placeholder={window.i18n('attachment')}
              multiple={true}
              ref={this.fileInput}
              type="file"
              onChange={() => void this.onChoseAttachment()}
            />
            {this.state.showRecordingView && typingEnabled ? (
              this.renderRecordingView()
            ) : (
              <>
                <div
                  className="send-message-input"
                  role="main"
                  onClick={this.focusCompositionBox} // used to focus on the textarea when clicking in its container
                  ref={el => {
                    this.container = el;
                  }}
                  data-testid="message-input"
                >
                  <BchatQuotedMessageComposition />

                  {this.renderStagedLinkPreview()}
                  {this.renderAttachmentsStaged()}

                  {typingEnabled && this.state.showFormatting && (
                    <FormattingToolbar editor={this.state.formatEditor ?? null} />
                  )}

                  <Flex
                    container={true}
                    flexDirection="row"
                    width="100%"
                    alignItems="center"
                    style={{ minHeight: '60px' }}
                    padding="10px 0"
                  >
                    {typingEnabled && this.renderAttachmentMenu()}
                    <div className="send-message-input__emoji-overlay">
                      {typingEnabled && (
                        <StyledEmojiPanelContainer
                          ref={this.emojiPanel}
                          onKeyDown={this.onKeyDown}
                          role="button"
                        >
                          <ToggleEmojiButton
                            ref={this.emojiPanelButton}
                            onClick={this.toggleEmojiPanel}
                          />
                        </StyledEmojiPanelContainer>
                      )}
                    </div>
                    {typingEnabled && (
                      <FormattingToggle
                        on={!!this.state.showFormatting}
                        onClick={() => {
                          setFormattingToolbarShown(!this.state.showFormatting);
                          this.setState({ showFormatting: !this.state.showFormatting });
                          this.editorRef?.focus();
                        }}
                      />
                    )}

                    {this.renderTextArea()}
                  </Flex>
                  {typingEnabled && <CodeBlockHint editor={this.state.formatEditor ?? null} />}
                </div>
                {typingEnabled && (draft.trim() || stagedAttachments.length !== 0) ? (
                  <div className={classNames('send-message-button')}>{this.sendButton()}</div>
                ) : (
                  <StartRecordingButton onClick={() => void this.onLoadVoiceNoteView()} />
                )}
              </>
            )}
            {typingEnabled && (
              <div ref={this.emojiPanel} onKeyDown={this.onKeyDown} role="button">
                {showEmojiPanel && (
                  <BchatEmojiPanel
                    onEmojiClicked={this.onEmojiClick}
                    show={showEmojiPanel}
                    ref={this.emojiPanel}
                  />
                )}
              </div>
            )}
          </>
        )}
      </>
    );
  }

  private onEmojiClick(emoji: FixedBaseEmoji) {
    const editor = this.editorRef; //  store editor ref from LexicalComposer

    editor.update(() => {
      const selection = $getSelection();

      if ($isRangeSelection(selection)) {
        emoji.native && selection.insertText(emoji.native); //  inserts at cursor
      }
    });
  }

  private renderTextArea() {
    const { selectedConversation, typingEnabled } = this.props;

    if (!selectedConversation) return null;

    const { isKickedFromGroup, left, isPrivate, isBlocked } = selectedConversation;

    const getPlaceholder = () => {
      if (isKickedFromGroup) return window.i18n('youGotKickedFromGroup');
      if (left) return window.i18n('youLeftTheGroup');
      if (isBlocked && isPrivate) return window.i18n('unblockToSend');
      if (isBlocked && !isPrivate) return window.i18n('unblockGroupToSend');
      return window.i18n('sendMessage');
    };

    const placeholder = getPlaceholder();

    const editorConfig = {
      namespace: 'ChatEditor',
      theme: {
        text: {
          bold: 'editor-text-bold',
          italic: 'editor-text-italic',
          strikethrough: 'editor-text-strikethrough', // ✅ IMPORTANT
          code: 'editor-text-code',
        },
        quote: 'markdown-quote',
      },
      nodes: [MentionNode, ListNode, ListItemNode, QuoteNode, CodeBlockNode], // ✅ important
      onError(error: any) {
        console.error(error);
      },
    };

    return (
      <LexicalComposer initialConfig={editorConfig}>
        <div
          className="chat-input-wrapper"
          ref={this.containerRef}
          onKeyDown={e => {
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.stopPropagation(); // Prevents parent containers from seeing the arrow keys
            }
          }}
        >
          <div className="editor-container">
            <EditorRefPlugin
              onReady={(editor: any) => {
                this.editorRef = editor;
                if (this.state.formatEditor !== editor) {
                  this.setState({ formatEditor: editor });
                }
                // back on the chat screen (a new message box): as it was left
                if (this.restoredKey !== this.props.selectedConversationKey) {
                  this.restoreDraft();
                }
              }}
            />
            <RichTextPlugin
              contentEditable={
                <ContentEditable
                  className="editor-input"
                  contentEditable={typingEnabled}
                  // onKeyDown={this.onKeyDown}
                  // aria-placeholder={placeholder}
                />
              }
              placeholder={null}
              ErrorBoundary={LexicalErrorBoundary}
            />
            <ComposerPlaceholder text={placeholder} />

            <HistoryPlugin />
            <ListPlugin />
            <TextFormatingPlugin onSendMessage={this.onSendMessage} />
            <FormattingShortcutsPlugin />
            <QuickFormatBarPlugin disabled={!!this.state.showFormatting} />
            <LinkDialogPlugin />
            <MentionPlugin
              fetchUsers={this.fetchUsersForGroup}
              renderSuggestion={(user: any) =>
                renderUserMentionRow(user, this.isMentionedInBox(user.id))
              }
              containerRef={this.containerRef}
              draft={this.state.draft}
              isSelected={(user: any) => this.isMentionedInBox(user.id)}
            />

            <OnChangePlugin
              onChange={editorState => {
                editorState.read(() => {
                  const text: string = serializeEditor();
                  this.setState({ draft: text });
                  updateDraftForConversation({
                    conversationKey: selectedConversation.id,
                    draft: text,
                  });
                  updateEditorStateForConversation({
                    conversationKey: selectedConversation.id,
                    editorState: JSON.stringify(editorState.toJSON()),
                  });
                  // the formats on at the caret, carried to the next chat opened with an empty box
                  if ($isRangeSelection($getSelection())) {
                    const state = $getFormatState();
                    setLastFormats({
                      bold: state.bold,
                      italic: state.italic,
                      strikethrough: state.strikethrough,
                      code: state.code,
                      number: state.number,
                      bullet: state.bullet,
                      quote: state.quote,
                      codeBlock: state.codeBlock,
                    });
                  }
                });
              }}
            />
          </div>
        </div>
      </LexicalComposer>
    );
  }

  private fetchUsersForOpenGroup = async (query: string) => {
    const mentionsInput = getMentionsInput(window?.inboxStore?.getState() || []);

    const filtered =
      mentionsInput
        ?.filter(Boolean)
        .filter(d => d.authorProfileName !== window.i18n('anonymous'))
        .filter(d => d.authorProfileName?.toLowerCase()?.includes(query.toLowerCase()))
        .map(user => ({
          id: user.id,
          value: user.authorProfileName, // ✅ display → value
        })) || [];

    return filtered;
  };
  private fetchUsersForGroup = async (query: string) => {
    let overridenQuery = query || '';

    if (!this.props.selectedConversation) {
      return [];
    }

    if (this.props.selectedConversation.isPublic) {
      return this.fetchUsersForOpenGroup(overridenQuery);
    }

    if (!this.props.selectedConversation.isPrivate) {
      return this.fetchUsersForClosedGroup(overridenQuery);
    }

    return [];
  };

  private fetchUsersForClosedGroup = async (query: string) => {
    const { selectedConversation } = this.props;
    if (!selectedConversation) return [];

    const allPubKeys = selectedConversation.members;
    if (!allPubKeys || allPubKeys.length === 0) return [];

    const allMembers = allPubKeys.map(pubKey => {
      const conv = getConversationController().get(pubKey);
      let profileName = window.i18n('anonymous');

      if (conv) {
        profileName = conv.getProfileName() || window.i18n('anonymous');
      }

      return {
        id: pubKey,
        authorProfileName: profileName,
      };
    });

    const members = allMembers
      .filter(Boolean)
      .filter(
        d =>
          d.authorProfileName?.toLowerCase()?.includes(query.toLowerCase()) || !d.authorProfileName
      );

    // ✅ Convert to Lexical format
    return members.map(user => ({
      id: user.id,
      value: user.authorProfileName || window.i18n('anonymous'),
    }));
  };

  private renderStagedLinkPreview(): JSX.Element | null {
    // Don't generate link previews if user has turned them off
    if (!(window.getSettingValue('link-preview-setting'))) {
      return null;
    }
    this.fetchUsersForGroup('');

    const { stagedAttachments, quotedMessageProps } = this.props;
    const { ignoredLink } = this.state;

    // Don't render link previews if quoted message or attachments are already added
    if (stagedAttachments.length !== 0 || quotedMessageProps?.id) {
      return null;
    }
    const normalizedDraft = normalizeForLinkDetection(this.state.draft);
    const links = LinkPreviews.findLinks(normalizedDraft, undefined);
    // we try to match the first link found in the current message
    // const links = LinkPreviews.findLinks(this.state.draft, undefined);
    if (!links || links.length === 0 || ignoredLink === links[0]) {
      if (this.state.stagedLinkPreview) {
        this.setState({
          stagedLinkPreview: undefined,
        });
      }
      return null;
    }
    const firstLink = links[0];
    // if the first link changed, reset the ignored link so that the preview is generated
    if (ignoredLink && ignoredLink !== firstLink) {
      this.setState({ ignoredLink: undefined });
    }
    if (firstLink !== this.state.stagedLinkPreview?.url) {
      // trigger fetching of link preview data and image
      this.fetchLinkPreview(firstLink);
    }

    // if the fetch did not start yet, just don't show anything
    if (!this.state.stagedLinkPreview) {
      return null;
    }

    const { isLoaded, title, domain, image } = this.state.stagedLinkPreview;

    return (
      <BchatStagedLinkPreview
        isLoaded={isLoaded}
        title={title}
        domain={domain}
        image={image}
        url={firstLink}
        onClose={url => {
          this.setState({ ignoredLink: url });
        }}
      />
    );
  }

  private fetchLinkPreview(firstLink: string) {
    // mark the link preview as loading, no data are set yet
    this.setState({
      stagedLinkPreview: {
        isLoaded: false,
        url: firstLink,
        domain: null,
        image: undefined,
        title: null,
      },
    });
    const abortController = new AbortController();
    this.linkPreviewAbortController?.abort();
    this.linkPreviewAbortController = abortController;
    setTimeout(() => {
      abortController.abort();
    }, LINK_PREVIEW_TIMEOUT);

    getPreview(firstLink, abortController.signal as any)
      .then(ret => {
        // we finished loading the preview, and checking the abortConrtoller, we are still not aborted.
        // => update the staged preview
        if (this.linkPreviewAbortController && !this.linkPreviewAbortController.signal.aborted) {
          this.setState({
            stagedLinkPreview: {
              isLoaded: true,
              title: ret?.title || null,
              url: ret?.url || null,
              domain: (ret?.url && LinkPreviews.getDomain(ret.url)) || '',
              image: ret?.image,
            },
          });
        } else if (this.linkPreviewAbortController) {
          this.setState({
            stagedLinkPreview: {
              isLoaded: false,
              title: null,
              url: null,
              domain: null,
              image: undefined,
            },
          });
          this.linkPreviewAbortController = undefined;
        }
      })
      .catch(err => {
        window?.log?.warn('fetch link preview: ', err);
        const aborted = this.linkPreviewAbortController?.signal.aborted;
        this.linkPreviewAbortController = undefined;
        // if we were aborted, it either means the UI was unmount, or more probably,
        // than the message was sent without the link preview.
        // So be sure to reset the staged link preview so it is not sent with the next message.

        // if we were not aborted, it's probably just an error on the fetch. Nothing to do excpet mark the fetch as done (with errors)

        if (aborted) {
          this.setState({
            stagedLinkPreview: undefined,
          });
        } else {
          this.setState({
            stagedLinkPreview: {
              isLoaded: true,
              title: null,
              url: firstLink,
              domain: null,
              image: undefined,
            },
          });
        }
      });
  }

  private onClickAttachment(attachment: AttachmentType) {
    this.setState({ showCaptionEditor: attachment });
  }

  private renderCaptionEditor(attachment?: AttachmentType) {
    if (attachment) {
      return this.renderStagedPreview(attachment);
    }
    return null;
  }

  private renderStagedPreview(attachment: AttachmentType) {
    const visual = (this.props.stagedAttachments || []).filter(
      a => isImageTypeSupported(a.contentType) || isVideoTypeSupported(a.contentType)
    );
    const index = visual.findIndex(a => a === attachment);
    if (index < 0) {
      return null;
    }
    const preview = (
      <StagedAttachmentPreview
        attachments={visual}
        index={index}
        onChangeIndex={(next: number) => {
          this.setState({ showCaptionEditor: visual[next] });
        }}
        onClose={() => {
          this.setState({ showCaptionEditor: undefined });
        }}
      />
    );
    const target = document.querySelector('.conversation-content .conversation-messages');
    return target ? createPortal(preview, target) : preview;
  }

  private renderAttachmentsStaged() {
    const { stagedAttachments } = this.props;
    const { showCaptionEditor } = this.state;

    if (stagedAttachments && stagedAttachments.length) {
      return (
        <>
          <StagedAttachmentList
            attachments={stagedAttachments}
            onClickAttachment={this.onClickAttachment}
            onAddAttachment={this.onChooseAttachment}
          />
          {this.renderCaptionEditor(showCaptionEditor)}
        </>
      );
    }
    return null;
  }

  private onChooseAttachment() {
    if (
      !this.props.selectedConversation?.didApproveMe &&
      this.props.selectedConversation?.isPrivate
    ) {
      ToastUtils.pushNoMediaUntilApproved();
      return;
    }
    this.setState({ selectionMenuIsVisble: false });
    window.inboxStore?.dispatch(closeShareContact());
    // first time only (per account - the flag lives in this account's storage, so it is asked
    // again after the account is deleted and restored): ask before opening the file picker
    if (!Storage.get(ATTACHMENT_PERMISSION_KEY)) {
      window.inboxStore?.dispatch(
        updateConfirmModal({
          title: window.i18n('attachmentPermissionTitle'),
          message: window.i18n('attachmentPermissionMessage'),
          okText: window.i18n('allow'),
          cancelText: window.i18n('deny'),
          okTheme: BchatButtonColor.Primary,
          iconShow: true,
          customIcon: <AttachmentPermissionIcon />,
          onClickOk: async () => {
            window.inboxStore?.dispatch(updateConfirmModal(null));
            // open the picker straight from the Allow click (it needs the click's user gesture)
            this.fileInput.current?.click();
            await Storage.put(ATTACHMENT_PERMISSION_KEY, true);
          },
          onClickClose: () => {
            window.inboxStore?.dispatch(updateConfirmModal(null));
          },
        })
      );
      return;
    }
    this.fileInput.current?.click();
  }

  private onChooseContacts() {
    if (
      !this.props.selectedConversation?.didApproveMe &&
      this.props.selectedConversation?.isPrivate
    ) {
      ToastUtils.pushNoContactUntilApproved();
      return;
    }
    window.inboxStore?.dispatch(closeRightPanel());
    window.inboxStore?.dispatch(openShareContact());
  }

  private async onChoseAttachment() {
    // Build attachments list
    let attachmentsFileList = null;

    // this is terrible, but we have to reset the input value manually.
    // otherwise, the user won't be able to select two times the same file for example.
    if (this.fileInput.current?.files) {
      attachmentsFileList = Array.from(this.fileInput.current.files);
      this.fileInput.current.files = null;
      this.fileInput.current.value = '';
    }
    if (!attachmentsFileList || attachmentsFileList.length === 0) {
      return;
    }
    this.props.onChoseAttachments(attachmentsFileList);
  }

  // Inside CompositionBoxInner class in CompositionBox.tsx

  private async onKeyDown(event: any) {
    if (event.key === 'Escape' && this.state.showEmojiPanel) {
      this.hideEmojiPanel();
    }
  }

  // private async onKeyUp() {
  //   if (!this.props.selectedConversationKey) {
  //     throw new Error('selectedConversationKey is needed');
  //   }
  //   const { draft } = this.state;
  //   // Called whenever the user changes the message composition field. But only
  //   //   fires if there's content in the message field after the change.
  //   // Also, check for a message length change before firing it up, to avoid
  //   // catching ESC, tab, or whatever which is not typing
  //   if (draft && draft.length && draft.length !== this.lastBumpTypingMessageLength) {
  //     const conversationModel = getConversationController().get(this.props.selectedConversationKey);
  //     if (!conversationModel) {
  //       return;
  //     }
  //     conversationModel.throttledBumpTyping();
  //     this.lastBumpTypingMessageLength = draft.length;
  //   }
  // }

  // a send still in progress (attachments being read and prepared): the send button / Return do
  // nothing until it is done, so the same message and attachments aren't sent twice
  private isSending = false;

  private async onSendMessage() {
    if (this.isSending) {
      return;
    }
    this.isSending = true;
    try {
      await this.sendMessageNow();
    } finally {
      this.isSending = false;
    }
  }

  private async sendMessageNow() {
    if (!this.props.selectedConversationKey) {
      throw new Error('selectedConversationKey is needed');
    }
    this.linkPreviewAbortController?.abort();

    const messagePlaintext = cleanMentions(this.state.draft);

    const { selectedConversation } = this.props;

    if (!selectedConversation) {
      return;
    }

    if (selectedConversation.isBlocked && selectedConversation.isPrivate) {
      ToastUtils.pushUnblockToSend();
      return;
    }
    if (selectedConversation.isBlocked && !selectedConversation.isPrivate) {
      ToastUtils.pushUnblockToSendGroup();
      return;
    }
    // Verify message length
    const msgLen = messagePlaintext.trim().length || 0;

    if (msgLen === 0 && this.props.stagedAttachments?.length === 0) {
      ToastUtils.pushMessageBodyMissing();
      return;
    }

    if (!selectedConversation.isPrivate && selectedConversation.left) {
      ToastUtils.pushYouLeftTheGroup();
      return;
    }
    if (!selectedConversation.isPrivate && selectedConversation.isKickedFromGroup) {
      ToastUtils.pushYouLeftTheGroup();
      return;
    }
    // secret group whose invites haven't all been sent yet - checked before the draft is cleared
    // below, so the typed message is kept for after the invites are retried
    if (!(await ensureCanSendInClosedGroup(this.props.selectedConversationKey))) {
      return;
    }

    const { quotedMessageProps } = this.props;

    const { stagedLinkPreview } = this.state;
    // Send message
    const extractedQuotedMessageProps = _.pick(
      quotedMessageProps,
      'id',
      'author',
      'text',
      'attachments',
      'direction'
    );

    // we consider that a link preview without a title at least is not a preview
    const linkPreview =
      stagedLinkPreview?.isLoaded && stagedLinkPreview.title?.length
        ? _.pick(stagedLinkPreview, 'url', 'image', 'title')
        : undefined;

    try {
      // this does not call call removeAllStagedAttachmentsInConvers
      const { attachments, previews } = await this.getFiles(linkPreview);
      this.props.sendMessage({
        body: messagePlaintext.trim(),
        attachments: attachments || [],
        quote: extractedQuotedMessageProps,
        preview: previews,
        groupInvitation: undefined,
      });

      window.inboxStore?.dispatch(
        removeAllStagedAttachmentsInConversation({
          conversationKey: this.props.selectedConversationKey,
        })
      );
      this.setState({
        showEmojiPanel: false,
        stagedLinkPreview: undefined,
        ignoredLink: undefined,
        draft: '',
      });
      if (this.editorRef) {
        this.editorRef.update(() => {
          const root = $getRoot();
          root.clear();

          const paragraph = $createParagraphNode();
          root.append(paragraph);
          paragraph.select();

          // Clear any lingering formatting state from the previous selection
          const selection = $getSelection();
          if ($isRangeSelection(selection)) {
            selection.format = 0;
          }
        });
        setTimeout(() => {
          this.editorRef.focus();
        }, 0);
      }
      updateDraftForConversation({
        conversationKey: this.props.selectedConversationKey,
        draft: '',
      });
    } catch (e) {
      // Message sending failed
      window?.log?.error(e);
    }
  }

  // this function is called right before sending a message, to gather really the files behind attachments.
  private async getFiles(
    linkPreview?: Pick<StagedLinkPreviewData, 'url' | 'title' | 'image'>
  ): Promise<{
    attachments: Array<StagedAttachmentImportedType>;
    previews: Array<StagedPreviewImportedType>;
  }> {
    const { stagedAttachments } = this.props;

    let attachments: Array<StagedAttachmentImportedType> = [];
    let previews: Array<StagedPreviewImportedType> = [];

    if (_.isEmpty(stagedAttachments)) {
      attachments = [];
    } else {
      // scale them down
      const files = await Promise.all(stagedAttachments.map(AttachmentUtil.getFileAndStoreLocally));
      attachments = _.compact(files);
    }

    if (!linkPreview || _.isEmpty(linkPreview) || !linkPreview.url || !linkPreview.title) {
      previews = [];
    } else {
      const sharedDetails = { url: linkPreview.url, title: linkPreview.title };
      // store the first image preview locally and get the path and details back to include them in the message
      const firstLinkPreviewImage = linkPreview.image;
      if (firstLinkPreviewImage && !isEmpty(firstLinkPreviewImage)) {
        const storedLinkPreviewAttachment = await AttachmentUtil.getFileAndStoreLocallyImageBuffer(
          firstLinkPreviewImage.data
        );
        if (storedLinkPreviewAttachment) {
          previews = [{ ...sharedDetails, image: storedLinkPreviewAttachment }];
        } else {
          // we couldn't save the image or whatever error happened, just return the url + title
          previews = [sharedDetails];
        }
      } else {
        // we did not fetch an image from the server
        previews = [sharedDetails];
      }
    }

    return { attachments, previews };
  }

  private async sendVoiceMessage(audioBlob: Blob) {
    if (!this.state.showRecordingView) {
      return;
    }
    const { selectedConversation } = this.props;
    if (selectedConversation?.isBlocked && selectedConversation?.isPrivate) {
      ToastUtils.pushUnblockToSend();
      return;
    }
    if (selectedConversation?.isBlocked && !selectedConversation?.isPrivate) {
      ToastUtils.pushUnblockToSendGroup();
      return;
    }
    // same as onSendMessage(): keep the recording rather than dropping it
    if (
      this.props.selectedConversationKey &&
      !(await ensureCanSendInClosedGroup(this.props.selectedConversationKey))
    ) {
      return;
    }
    const savedAudioFile = await processNewAttachment({
      data: await audioBlob.arrayBuffer(),
      isRaw: true,
      contentType: MIME.AUDIO_MP3,
    });

    // { ...savedAudioFile, path: savedAudioFile.path },
    const audioAttachment: StagedAttachmentType = {
      file: new File([], 'bchat-audio-message'), // this is just to emulate a file for the staged attachment type of that audio file
      contentType: MIME.AUDIO_MP3,
      size: savedAudioFile.size,
      fileSize: null,
      screenshot: null,
      fileName: 'bchat-audio-message',
      thumbnail: null,
      url: '',
      isVoiceMessage: true,
      path: savedAudioFile.path,
    };
    const { quotedMessageProps } = this.props;
    const extractedQuotedMessageProps = _.pick(
      quotedMessageProps,
      'id',
      'author',
      'text',
      'attachments',
      'direction'
    );
    this.props.sendMessage({
      body: '',
      attachments: [audioAttachment],
      preview: undefined,
      quote: extractedQuotedMessageProps,
      groupInvitation: undefined,
    });

    this.onExitVoiceNoteView();
  }

  private async onLoadVoiceNoteView() {
    // the mic closes the attachment options (they stayed open over the recorder)
    this.setState({ selectionMenuIsVisble: false });
    if (!getMediaPermissionsSettings()) {
      window.inboxStore?.dispatch(
        updateConfirmModal({
          title: window.i18n('audioPermissionNeededTitle'),
          message: window.i18n('audioPermissionNeeded'),
          okText: window.i18n('allow'),
          cancelText: window.i18n('deny'),
          okTheme: BchatButtonColor.Primary,
          onClickOk: async () => {
            await window.toggleMediaPermissions();
            // this.forceUpdate();
            window.inboxStore?.dispatch(updateConfirmModal(null));
          },
          closeAfterInput: false,
          iconShow: true,
          customIcon: (
            <MicrophoneAccessIcon />
          ),
        })
      );
      return;
    }
    this.setState({
      showRecordingView: true,
      showEmojiPanel: false,
      selectionMenuIsVisble: false,
    });
    window.inboxStore?.dispatch(updateIsCurrentlyRecording(true));
  }

  private onExitVoiceNoteView() {
    this.setState({ showRecordingView: false });
  }

  // opening a chat: the message box's editor is created a moment after the chat screen (and again when
  // the first chat is picked), so keep trying for ~1s until the caret is in it
  private focusTimer?: ReturnType<typeof setTimeout>;
  private focusWhenReady(tries = 16) {
    if (this.focusTimer) {
      clearTimeout(this.focusTimer);
    }
    const attempt = (left: number) => {
      this.focusCompositionBox();
      const root: HTMLElement | null = this.editorRef?.getRootElement?.() ?? null;
      if (left > 1 && (!root || document.activeElement !== root)) {
        this.focusTimer = setTimeout(() => attempt(left - 1), 60);
      }
    };
    this.focusTimer = setTimeout(() => attempt(tries), 0);
  }

  // the caret into the message box (opening a chat, adding an attachment / reply, a click anywhere in
  // the box). The box is the Lexical editor: the old textarea ref is no longer attached to anything.
  // A click on the text itself keeps the caret where it was clicked.
  private focusCompositionBox(event?: any) {
    const editor = this.editorRef;
    if (!editor || this.props.typingEnabled === false) {
      return;
    }
    const root: HTMLElement | null = editor.getRootElement();
    if (event?.target && root?.contains(event.target)) {
      return;
    }
    // clicks in popups opened from the box (the Add link fields...) reach here through React too, but
    // they are not in the box: leave the caret in the field that was clicked
    if (event?.target && !this.container?.contains(event.target)) {
      return;
    }
    if (root && document.activeElement === root) {
      return;
    }
    editor.focus(undefined, { defaultSelection: 'rootEnd' });
  }
}

const mapStateToProps = (state: StateType) => {
  return {
    quotedMessageProps: getQuotedMessage(state),
    selectedConversation: getSelectedConversation(state),
    selectedConversationKey: getSelectedConversationKey(state),
    typingEnabled: getIsTypingEnabled(state),
    isMe: getIsSelectedNoteToSelf(state),
  };
};

const smart = connect(mapStateToProps);

export const CompositionBox: any = smart(CompositionBoxInner);

export const normalizeForLinkDetection = (text: string) => {
  return text
    .replace(/[\*_~]/g, '') // remove all markdown symbols
    .replace(/`([^`]+)`/g, '$1');
};

/** The caret at the end of a restored message box - inside a format left on (an empty bold run...). */
const $selectDraftEnd = () => {
  const last = $getRoot().getLastChild();
  if (!$isElementNode(last)) {
    return;
  }
  if (last.getType() === 'codeblock') {
    last.selectEnd();
    return;
  }
  const line = $isListNode(last) ? last.getLastChild() : last;
  if (!$isElementNode(line)) {
    last.selectEnd();
    return;
  }
  const text = line
    .getAllTextNodes()
    .filter((n): boolean => !isHiddenMarker(n))
    .pop();
  if (text) {
    text.selectEnd();
  } else {
    line.selectEnd();
  }
};

export function EditorRefPlugin({ onReady }: any) {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    onReady(editor);
  }, [editor]);

  return null;
}

function $isMentionNode(node: LexicalNode): node is MentionNode {
  return node.getType() === 'mention';
}

/**
 * A line's text as markdown (a paragraph, list item or quote): the bold / italic / strike / code runs
 * across its nodes wrapped once each, as typed (nested formats stay nested: "*bold _both_*").
 */
function serializeInline(node: ElementNode): string {
  const children = node.getChildren();
  let content = '';

  // the formats open at this point, in the order they were opened: they close in the reverse order
  // ("_italic *both*_"), so nested formats stay nested in what is sent
  const open: Array<{ format: TextFormatType; mark: string }> = [];
  const closeAll = () => {
    let marks = '';
    while (open.length) {
      marks += open.pop()?.mark || '';
    }
    return marks;
  };
  const INLINE_FORMATS: Array<TextFormatType> = ['bold', 'italic', 'strikethrough', 'code'];
  const markFor = (format: TextFormatType, textNode: TextNode) => {
    if (format === 'code') {
      return (textNode.getStyle() || '').includes('data-triple-backtick: true') ? '```' : '`';
    }
    return format === 'bold' ? '*' : format === 'italic' ? '_' : '~';
  };
  let closedLast = false; // the last text added ended with closing markers

  for (let i = 0; i < children.length; i++) {
    const child = children[i];

    if ($isLinkTextNode(child)) {
      // close the open formats, then the link as markdown
      content += closeAll();
      content += serializeFormattedLink(child as any);
      continue;
    }
    if ($isTextNode(child)) {
      if (child.isToken()) continue;

      // the zero-width space that holds the caret in an empty bold / italic run is never sent
      let text = stripZeroWidth(child.getTextContent());
      if (!text) continue;

      const isCode = child.hasFormat('code');
      const formats = INLINE_FORMATS.filter(format => child.hasFormat(format));

      // inline code over several lines (Shift + Return inside it): each line is its own `code`, as
      // the box shows it - a backtick pair can't span lines in the chat
      if (
        isCode &&
        text.includes('\n') &&
        !(child.getStyle() || '').includes('data-triple-backtick: true')
      ) {
        content += closeAll();
        // bold / italic / strike code: each line keeps its marks around the backticks (*`code`*)
        const outer = formats.filter(format => format !== 'code').map(format => markFor(format, child));
        const opening = outer.join('');
        const closing = [...outer].reverse().join('');
        const codeLines = text
          .split('\n')
          .map(line => {
            const [, lead, code, trail] = line.match(/^(\s*)([\s\S]*?)(\s*)$/) || ['', '', line, ''];
            return code ? `${lead}${opening}\`${code}\`${closing}${trail}` : line;
          })
          .join('\n');
        // code typed straight after a letter ("KJ`code`"): a word joiner keeps its opening mark at
        // a word edge, as for one-line code, or the chat shows the backticks as text
        if (/[A-Za-z0-9]$/.test(content) && /^[*_~`]/.test(codeLines)) {
          content += '\u2060';
        }
        content += codeLines;
        // ...and the same after its closing mark, when a letter follows
        closedLast = /[*_~`]$/.test(codeLines);
        continue;
      }

      // bold / italic / strike that starts on code already open (`ab`*`cd`*): the code is closed
      // first, then opened again inside the new marks - no marks inside the backticks
      if (
        open.some(o => o.format === 'code') &&
        formats.some(format => format !== 'code' && !open.some(o => o.format === format))
      ) {
        while (open.some(o => o.format === 'code')) {
          content += open.pop()?.mark || '';
        }
        closedLast = true;
      }

      // open what this text has and is not open yet
      let prefix = '';
      formats.forEach(format => {
        if (!open.some(o => o.format === format)) {
          const mark = markFor(format, child);
          open.push({ format, mark });
          prefix += mark;
        }
      });

      // the next text that is sent (hidden markers and caret holders skipped)
      let nextValidNode = null;
      for (let j = i + 1; j < children.length; j++) {
        const next = children[j];
        if (
          $isTextNode(next) &&
          !$isLinkTextNode(next) &&
          (next.isToken() || stripZeroWidth(next.getTextContent()) === '')
        ) {
          continue;
        }
        nextValidNode = next;
        break;
      }
      const nextFormats = $isTextNode(nextValidNode)
        ? INLINE_FORMATS.filter(format => (nextValidNode as TextNode).hasFormat(format))
        : [];

      // close (innermost first) until only formats the next text keeps are open
      let suffix = '';
      while (open.some(o => !nextFormats.includes(o.format))) {
        suffix += open.pop()?.mark || '';
      }

      // a closing marker followed straight by a letter ("*bold*text") or an opening one right
      // after a letter ("text*bold*") would not read as formatting on the other side - an invisible
      // word joiner (U+2060) between them keeps the markers at a word edge
      const ALNUM = /[A-Za-z0-9]/;
      // spaces at the edge of a bold / italic / strike / inline code run go outside its markers
      // ("*word *" is sent as "*word* ") - a marker next to a space would not read as formatting on
      // the other side
      // a run of only spaces (the space left after a link in bold text) is sent without markers
      if (prefix && suffix && text.trim() === '') {
        prefix = '';
        suffix = '';
      }
      let lead = '';
      let trail = '';
      if (!isCode || !(child.getStyle() || '').includes('data-triple-backtick: true')) {
        const leading = prefix ? text.match(/^\s+/) : null;
        if (leading && leading[0].length < text.length) {
          lead = leading[0];
          text = text.slice(lead.length);
        }
        const trailing = suffix ? text.match(/\s+$/) : null;
        if (trailing && trailing[0].length < text.length) {
          trail = trailing[0];
          text = text.slice(0, -trail.length);
        }
      }
      const piece = lead + prefix + text + suffix + trail;
      if (
        content &&
        ALNUM.test(piece[0]) === false &&
        prefix &&
        ALNUM.test(content[content.length - 1])
      ) {
        content += '\u2060';
      } else if (closedLast && ALNUM.test(piece[0])) {
        content += '\u2060';
      }
      content += piece;
      closedLast = suffix.length > 0 && !trail;
    } else if ($isMentionNode(child)) {
      // a mention made bold / italic / strike (selected, then the toolbar): its own marks around it -
      // a word joiner keeps them at a word edge beside a letter, as for text
      content += closeAll();
      const MARKS: Record<string, string> = { bold: '*', italic: '_', strikethrough: '~' };
      const marks = child.getFormats().map(format => MARKS[format]);
      const opening = marks.join('');
      const closing = [...marks].reverse().join('');
      if (opening && /[A-Za-z0-9]$/.test(content)) {
        content += '\u2060';
      }
      content += opening + serializeNode(child) + closing;
      closedLast = closing.length > 0;
    } else {
      // Close all active formats before rendering a non-text node
      content += closeAll();
      closedLast = false;

      content += serializeNode(child);
    }
  }

  return content;
}

export const serializeNode = (node: LexicalNode): string => {
  // a link from the formatting toolbar: [text](https://address)
  if ($isLinkTextNode(node)) {
    return serializeFormattedLink(node as any);
  }
  if ($isTextNode(node) && node.isToken()) {
    return '';
  }

  // ✅ Mention
  if ($isMentionNode(node)) {
    return `@ￒ${node.getId()}ￗ${node.getDisplay()}ￒ`;
  }

  // ✅ Lists (Ordered & Unordered)
  if ($isListNode(node)) {
    const listType = node.getListType();
    const start = node.getStart() ?? 1;

    // an empty item is not sent (no lone "-" / "1."), and the numbers skip it
    let number = start;
    const listContent = node
      .getChildren()
      .map(child => {
        if ($isListItemNode(child)) {
          // spaces at the start of the item are left out: "-  text" would not read as a list item
          const content = serializeInline(child)
            .replace(/\n+$/, '')
            .replace(/^[ \t\u00A0]+/, '');
          if (!stripZeroWidth(content).trim()) {
            return null;
          }
          const prefix = listType === 'number' ? `${number++}. ` : '- ';
          return `${prefix}${content}`;
        }

        return serializeNode(child);
      })
      .filter((line): line is string => line !== null && line !== '')
      .join('\n');
    return listContent ? `${listContent}\n` : '';
  }

  // ``` code block box: its lines as typed, between ``` (the chat shows it as a code block)
  if (node.getType() === 'codeblock' && $isElementNode(node)) {
    // a member mentioned inside the box is sent as a mention, as anywhere else in the message (they
    // are notified; the chat shows their name in the code)
    const code = node
      .getChildren()
      .map(child =>
        $isLineBreakNode(child)
          ? '\n'
          : $isMentionNode(child)
          ? serializeNode(child)
          : child.getTextContent()
      )
      .join('');
    return code.trim() ? `\`\`\`${code}\`\`\`\n` : '';
  }

  // ✅ Quotes
  if ($isQuoteNode(node)) {
    const content = serializeInline(node);
    const cleanContent = content.replace(/\n+$/, '');
    // empty lines at the start / end of the quote are not sent (no lone ">"), nor an empty quote;
    // empty lines between its text stay, as in the box
    const lines = cleanContent.split('\n');
    const isEmpty = (line: string) => stripZeroWidth(line).trim() === '';
    while (lines.length && isEmpty(lines[0])) {
      lines.shift();
    }
    while (lines.length && isEmpty(lines[lines.length - 1])) {
      lines.pop();
    }
    // spaces at the start of a line are left out: ">  text" would not read as a quote
    return lines.length
      ? lines.map(line => `> ${line.replace(/^[ \t\u00A0]+/, '')}`).join('\n') + '\n'
      : '';
  }

  // ✅ Line Breaks
  if ($isLineBreakNode(node)) {
    return '\n';
  }

  // ✅ Text fallback (if called directly on TextNode instead of ElementNode)
  if ($isTextNode(node)) {
    let text = stripZeroWidth(node.getTextContent());
    if (!text) return '';
    if (node.hasFormat('code')) {
      const style = node.getStyle() || '';
      return style.includes('data-triple-backtick: true') ? `\`\`\`${text}\`\`\`` : `\`${text}\``;
    }
    if (node.hasFormat('strikethrough')) text = `~${text}~`;
    if (node.hasFormat('italic')) text = `_${text}_`;
    if (node.hasFormat('bold')) text = `*${text}*`;
    return text;
  }

  // ✅ Paragraphs & Generic Elements (Flawless contiguous format wrapping)
  if ($isElementNode(node)) {
    const content = serializeInline(node);
    if ($isParagraphNode(node)) {
      return content ? `${content}\n` : '\n';
    }
    return content;
  }

  return '';
};

export const serializeEditor = () => {
  return stripZeroWidth(serializeNode($getRoot()));
};
