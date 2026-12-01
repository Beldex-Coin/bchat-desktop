import  { useCallback } from 'react';
import { BchatIcon, BchatIconButton } from '../icon';
import styled from 'styled-components';
import { useDispatch, useSelector } from 'react-redux';
import { quoteMessage } from '../../state/ducks/conversations';
import { getQuotedMessage } from '../../state/selectors/conversations';
import { getAlt, isAudio } from '../../types/Attachment';
import { AUDIO_MP3 } from '../../types/MIME';
import { Flex } from '../basic/Flex';
import { Image } from './Image';

import { GoogleChrome } from '../../util';
import classNames from 'classnames';
import { Room } from './message/message-item/GroupInvitation';
import { FontSizeChanger } from '../settings/ChangeChatFontSetting';
import { BchatJoinableRoomAvatar } from '../leftpane/overlay/BchatJoinableDefaultRooms';
import { StateType } from '../../state/reducer';
import { renderMarkdownBlocks } from './message/message-content/MessageBody';
import {
  getQuotedCode,
  QuotedCodeChip,
  QuotedCodeLines,
  QuotedCodeMore,
} from './message/message-content/QuotedCode';
import { useConversationUsernameOrShorten, useIsPrivate } from '../../hooks/useParamSelector';
import { UserUtils } from '../../bchat/utils';
import { isNewDesign } from '../../theme/newDesign';

const QuotedMessageComposition = styled.div`
  width: 100%;
  margin-top: 15px;
  // padding-inline-end: var(--margins-md);
  // padding-inline-start: var(--margins-md);
`;

const QuotedMessageCompositionReply = styled.div`
  // background: var(--color-quote-bottom-bar-background);
  // border-radius: var(--margins-sm);
  padding: var(--margins-xs);
  box-shadow: var(--color-bchat-shadow);
  // margin: var(--margins-xs);
  background: var(--color-untrust-media-bg);
  border-radius: 16px;
  min-height: 70px;
  width: 100%;
  margin-inline-end: 10px;

  .group-details {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 15px 0;
    min-width: 249px;
    .group-name {
      font-weight: 600;
    }
    .group-type {
      overflow: hidden;
      text-overflow: ellipsis;
      font-weight: 300;
    }
  }
  .inline-code{
  backdrop-filter: brightness(2);
  }
`;

const Subtle = styled.div<{isquotedMessage:boolean}>`
  font-size: ${props => props.isquotedMessage ? '14px' : '16px'};
  overflow: hidden;
  text-overflow: ellipsis;
  word-break: break-all;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  display: ${props => props.isquotedMessage ? 'flex' : 'block'};
  color: var(--color-text);
  margin-inline-end: 9px;
  flex-direction: ${props => props.isquotedMessage ? 'column' : 'row'};
`;
const VerticalLine = styled.div`
  width: 5px;
  background-color: var(--color-untrusted-vertical-bar);
  height: 60px;
  border-radius: 10px;
  margin-inline-end: 10px;
`;
// const ReplyingTo = styled.div`
//   color: var(--color-text);
// `;
export const BchatQuotedMessageComposition = () => {
  const quotedMessageProps = useSelector(getQuotedMessage);
  const joinableRooms = useSelector((state: StateType) => state.defaultRooms);

  const dispatch = useDispatch();
  const { text: body, attachments,direction } = quotedMessageProps || {};
  let groupInvitation: { name: string; url: string }| undefined;
  let sharedContactList:{ address: string; name: string }| undefined;
  let paymentDetails:{amount:string,txnId:string,msgType:string}|undefined;
  

  const hasAttachments = attachments && attachments.length > 0;
  const SUPPORTED_PROTOCOLS = /^(http|https):/i;
  const isLink = SUPPORTED_PROTOCOLS.test(body || '');
  let hasImageAttachment = false;

  let firstImageAttachment;
  // we have to handle the case we are trying to reply to an audio message

  if (attachments?.length && attachments[0].contentType !== AUDIO_MP3 && attachments[0].thumbnail) {
    firstImageAttachment = attachments[0];
    hasImageAttachment = true;
  }

  const hasAudioAttachment =
    hasAttachments && attachments && attachments.length > 0 && isAudio(attachments);

  const hasImageAttachmentNotTrusted =
    hasAttachments &&
    GoogleChrome.isImageTypeSupported(attachments[0].contentType) &&
    !attachments[0].thumbnail;
  const hasPdfAttachmentNotTrusted =
    hasAttachments && attachments[0]?.contentType === 'application/pdf';
  const hasVideoAttachment =
    hasAttachments && GoogleChrome.isVideoTypeSupported(attachments[0]?.contentType);
  const getIconType = () => {
    if (hasImageAttachmentNotTrusted) return 'image';
    if (hasPdfAttachmentNotTrusted) return 'file';
    if (!hasImageAttachment && hasVideoAttachment) return 'movie';
    return null;
  };

  const iconType = getIconType();

  const isGroupConversation = !useIsPrivate(quotedMessageProps?.convoId);
  const isDark = isNewDesign();
  const authorName = useConversationUsernameOrShorten(quotedMessageProps?.author);
  // dark, group chats (Figma 5296:5877): who wrote the quoted message, above its text
  const quotedAuthor =
    isDark && isGroupConversation && quotedMessageProps?.author
      ? UserUtils.isUsFromCache(quotedMessageProps.author)
        ? window.i18n('you')
        : authorName
      : undefined;

  const removeQuotedMessage = useCallback(() => {
    dispatch(quoteMessage(undefined));
  }, []);

  if (!quotedMessageProps?.id) {
    return null;
  }
  if (body && body.startsWith(`{"kind"`)) {
    const parsed = JSON.parse(body);
    if (parsed.kind['@type'] === 'OpenGroupInvitation') {
      groupInvitation={
        name:parsed.kind.groupName,
        url:parsed.kind.groupUrl,
      }
    }
    if (parsed.kind['@type'] === 'Payment') {
      const types =direction === 'incoming' ? 'Received' : 'Sent';
      paymentDetails={
        amount:parsed.kind.amount,
        txnId:parsed.kind.txnId,
        msgType:types
      }
    }
    if (parsed.kind['@type'] === 'SharedContact') {
      sharedContactList={
        address:parsed.kind.address,
        name:parsed.kind.name
      }
    }
  }
  const namesArray = sharedContactList?.name && JSON.parse(sharedContactList.name);
  const socialGrp: Room[] = joinableRooms.rooms.filter(
    (item: Room) => groupInvitation?.name === item.name
  );

  const quotedCode = !hasAttachments && !body?.startsWith(`{"kind"`) ? getQuotedCode(body) : null;
  const validatedBody = !body?.startsWith(`{"kind"`) && validateForBrokenFormat(body||'', 100);
  const formattedText = validatedBody ? renderMarkdownBlocks(validatedBody, true, isGroupConversation) : null;
  const isquotedMessage = !!body && body.startsWith('> ');
  // the invitation / payment / shared contact card of the quoted message: in a group chat it sits
  // under "You" / the sender, in place of the (empty) text line
  const hasKindCard = !!(groupInvitation || paymentDetails || sharedContactList);
  const kindCard = (
    <>
      {groupInvitation && (
        <div className="group-details">
          <Flex container={true} flexDirection="column" cursor="pointer">
            <span className="group-name" style={{ fontSize: `${FontSizeChanger(18)}px` }}>
              {groupInvitation.name}
            </span>
            <span className="group-type" style={{ fontSize: `${FontSizeChanger(14)}px` }}>
              {window.i18n('socialGroupInvitation')}
            </span>
          </Flex>

          <BchatJoinableRoomAvatar
            completeUrl={socialGrp[0]?.completeUrl}
            name={socialGrp[0]?.name}
            roomId={socialGrp[0]?.id}
            base64Data={socialGrp[0]?.base64Data}
            onClick={() => {}}
          />
        </div>
      )}

      {paymentDetails && (
        <div className="group-details">
          <Flex container={true} flexDirection="column" cursor="pointer">
            <span className="group-name" style={{ fontSize: `${FontSizeChanger(18)}px` }}>
              {window.i18n('paymentDetails', [
              paymentDetails.msgType,
              ])}
            </span>
            <span className="group-type" style={{ fontSize: `${FontSizeChanger(14)}px` }}>
              {paymentDetails.amount} BDX
            </span>
          </Flex>
        </div>
      )}
      {sharedContactList && (
        <div className="group-details">
          <Flex container={true} flexDirection="column" cursor="pointer">
            <span className="group-name" style={{ fontSize: `${FontSizeChanger(18)}px` }}>
              {window.i18n('sharedContactLabel')}
            </span>
            
            <span className="group-type" style={{ fontSize: `${FontSizeChanger(14)}px`,textTransform: 'capitalize' }}>
              <span style={{marginInlineEnd:'5px'}}>
                <BchatIcon iconType={'avatarOutline'} iconSize={13} strokeWidth={'1px'} strokeColor={'var(--color-text)'}  iconColor={'var(--color-text)'} />
              </span>
              {namesArray.length > 1
                ? window.i18n(
                    namesArray.length > 2 ? 'sharedContactAndOthers' : 'sharedContactAndOther',
                    [namesArray[0], String(namesArray.length - 1)]
                  )
                : namesArray[0] ?? ''}
            </span>
          </Flex>
        </div>
      )}
    </>
  );
  return (
    <QuotedMessageComposition className="reply-preview">
      <Flex
        container={true}
        justifyContent="space-between"
        flexGrow={1}
        margin={'var(--margins-xs)'}
        alignItems="center"
      >
        {/* <ReplyingTo>{window.i18n('replyingToMessage')}</ReplyingTo> */}

        {quotedCode ? (
          // replying to a code message (Figma 6731:5576): "Replying to" the sender over the code's
          // first lines, with "</> CODE · N LINES" and "+N more lines"
          <QuotedMessageCompositionReply className="reply-preview__card reply-preview__card--code">
            <VerticalLine className="reply-preview__bar" />
            <div className="reply-code">
              <div className="reply-code__head">
                <span className="reply-code__label">{window.i18n('replyingTo')}</span>
                <span className="reply-code__sender">
                  {quotedMessageProps.author && UserUtils.isUsFromCache(quotedMessageProps.author)
                    ? window.i18n('you')
                    : authorName}
                </span>
              </div>
              <div className="reply-code__snippet">
                <QuotedCodeLines lines={quotedCode} />
                <div className="reply-code__meta">
                  <QuotedCodeChip lineCount={quotedCode.length} />
                  <QuotedCodeMore lines={quotedCode} />
                </div>
              </div>
            </div>
          </QuotedMessageCompositionReply>
        ) : (
          <QuotedMessageCompositionReply className="reply-preview__card">
            <Flex
              container={true}
              justifyContent="flex-start"
              margin={'var(--margins-xs)'}
              alignItems="center"
              className='QuotedMessageCompositionReply'
            >
              {/* the bar on every reply; a link adds the square tile with the chain icon (Figma 5296:6088) */}
              <VerticalLine className="reply-preview__bar" />
              {isLink && (
                <span className="reply-preview__link-tile">
                  <BchatIcon iconType="chainLink" iconSize={20} iconColor="var(--pal-t-acacac)" />
                </span>
              )}
              {quotedAuthor ? (
                <div className="reply-preview__body">
                  <div className="reply-preview__author">{quotedAuthor}</div>
                  {hasKindCard ? (
                    kindCard
                  ) : (
                    <Subtle isquotedMessage={isquotedMessage} className="reply-preview__text">
                      {(hasAttachments && window.i18n('mediaMessage')) || formattedText}
                    </Subtle>
                  )}
                </div>
              ) : (
                <Subtle isquotedMessage={isquotedMessage} className="reply-preview__text">
                  {(hasAttachments && window.i18n('mediaMessage')) || formattedText}
                </Subtle>
              )}

              {!quotedAuthor && kindCard}

              {hasImageAttachment && (
                <Image
                  alt={getAlt(firstImageAttachment)}
                  attachment={firstImageAttachment}
                  height={100}
                  width={100}
                  url={firstImageAttachment.thumbnail.objectUrl}
                />
              )}
              {iconType && (
                <div
                  className={classNames(
                    'module-quote__icon-container__icon',
                    `module-quote__icon-container__icon--${iconType}`
                  )}
                />
              )}

              {hasAudioAttachment && <BchatIcon iconType="microphone" iconSize="huge" />}
            </Flex>
          </QuotedMessageCompositionReply>
        )}
        <span className="reply-preview__close">
          <BchatIconButton iconType="exit" iconSize={24} onClick={removeQuotedMessage} />
        </span>
      </Flex>
    </QuotedMessageComposition>
  );
};

const FORMAT_SYMBOLS = ['```', '`', '*', '_', '~'];
// const LIST_SYMBOLS = ['-', '* ', '>']; // Added list and quote indicators

export function validateForBrokenFormat(text: string, limit = 100): string {
  if (!text) return text;

  // Step 1: Slice the text to your limit
  let preview = text.slice(0, limit).trim();

  /**
   * This looks for a space followed by a hyphen (e.g., " -") 
   * and replaces it with a newline + hyphen ("\n-").
   */
  if (preview.includes(' -')) {
    preview = preview.replace(/\s-/g, '\n-');
  }

  // Step 3: Handle Triple Backticks (Code Blocks)
  if (preview.includes('```')) {
    const tripleBacktickCount = (preview.match(/```/g) || []).length;
    if (tripleBacktickCount % 2 !== 0) {
      preview = preview + '```';
    }
  }

  // Step 4: Handle single-character wrap symbols (*, _, ~, `)
  const firstChar = preview[0];
  if (FORMAT_SYMBOLS.includes(firstChar) && firstChar !== '`') {
    const regex = new RegExp(`\\${firstChar}`, 'g');
    const count = (preview.match(regex) || []).length;

    if (count % 2 !== 0) {
      preview = preview + firstChar;
    }
  }

  return preview ;
}