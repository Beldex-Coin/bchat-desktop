import { PubKey } from '../bchat/types';
import { getConversationController } from '../bchat/conversations';

const MENTION_IN_CODE = new RegExp(`@${PubKey.regexForPubkeys}`, 'g');

/**
 * Code (a code block, inline code) as it is shown and copied: a member mentioned in it - sent as @
 * and their id, so they are notified - reads as @ and their name.
 */
export const codeWithNames = (code: string) =>
  code.replace(MENTION_IN_CODE, mention => {
    const convo = getConversationController().get(mention.slice(1));
    return convo ? `@${convo.getContactProfileNameOrShortenedPubKey()}` : mention;
  });
