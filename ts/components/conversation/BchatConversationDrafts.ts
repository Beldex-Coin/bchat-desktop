// keep this draft state local to not have to do a redux state update (a bit slow with our large state for some computers)
const draftsForConversations: Record<string, string> = {};

export function getDraftForConversation(conversationKey?: string) {
  if (!conversationKey || !draftsForConversations[conversationKey]) {
    return '';
  }
  return draftsForConversations[conversationKey] || '';
}

export function updateDraftForConversation({
  conversationKey,
  draft,
}: {
  conversationKey: string;
  draft: string;
}) {
  draftsForConversations[conversationKey] = draft;
}

// the message box as it was left - formats switched on with nothing typed yet, lists, a code block -
// so it comes back the same when the chat is opened again (the draft above is only its text)
const editorStatesForConversations: Record<string, string> = {};

export function getEditorStateForConversation(conversationKey?: string) {
  return (conversationKey && editorStatesForConversations[conversationKey]) || '';
}

export function updateEditorStateForConversation({
  conversationKey,
  editorState,
}: {
  conversationKey: string;
  editorState: string;
}) {
  editorStatesForConversations[conversationKey] = editorState;
}

// the formatting toolbar ("Aa") stays open or closed across chats and screens until it is toggled
let formattingToolbarShown = false;

export function isFormattingToolbarShown() {
  return formattingToolbarShown;
}

export function setFormattingToolbarShown(shown: boolean) {
  formattingToolbarShown = shown;
}

// the formats on at the caret in the message box last used (bold, a list, a quote...): a chat opened
// with an empty message box starts with them on, so a format picked carries over to the next chat
let lastFormats: Partial<Record<CarriedFormat, boolean>> = {};
export type CarriedFormat =
  | 'bold'
  | 'italic'
  | 'strikethrough'
  | 'code'
  | 'number'
  | 'bullet'
  | 'quote'
  | 'codeBlock';

export function getLastFormats() {
  return lastFormats;
}

export function setLastFormats(formats: Partial<Record<CarriedFormat, boolean>>) {
  lastFormats = formats;
}
