import React, { useState } from 'react';
import classNames from 'classnames';

import * as MIME from '../../../../../ts/types/MIME';
import * as GoogleChrome from '../../../../../ts/util/GoogleChrome';

import { useSelector } from 'react-redux';

import { noop } from 'lodash';
import { useDisableDrag } from '../../../../hooks/useDisableDrag';
import { useEncryptedFileFetch } from '../../../../hooks/useEncryptedFileFetch';
import { PubKey } from '../../../../bchat/types';
import {
  getSelectedConversationKey,
  isPublicGroupConversation,
} from '../../../../state/selectors/conversations';
import { ContactName } from '../../ContactName';
import { MessageBody } from './MessageBody';
import { getQuotedCode, QuotedCodeChip, QuotedCodeLines, QuotedCodeMore } from './QuotedCode';
import { useIsPrivate } from '../../../../hooks/useParamSelector';
import styled from 'styled-components';
import { BchatIcon } from '../../../icon';
import { Flex } from '../../../basic/Flex';
import { validateForBrokenFormat } from '../../BchatQuotedMessageComposition';

export type QuotePropsWithoutListener = {
  attachment?: QuotedAttachmentType;
  sender: string;
  authorProfileName?: string;
  authorName?: string;
  isFromMe: boolean;
  isIncoming: boolean;
  text: string | null;
  isSharedContact?: boolean;
  referencedMessageNotFound: boolean;
};

export type QuotePropsWithListener = QuotePropsWithoutListener & {
  onClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
};

export interface QuotedAttachmentType {
  contentType: MIME.MIMEType;
  fileName: string;
  /** Not included in protobuf */
  isVoiceMessage: boolean;
  thumbnail?: Attachment;
}

interface Attachment {
  contentType: MIME.MIMEType;
  /** Not included in protobuf, and is loaded asynchronously */
  objectUrl?: string;
}

function validateQuote(quote: QuotePropsWithoutListener): boolean {
  if (quote.text) {
    return true;
  }

  if (quote.attachment) {
    return true;
  }

  return false;
}

function getObjectUrl(thumbnail: Attachment | undefined): string | undefined {
  if (thumbnail && thumbnail.objectUrl) {
    return thumbnail.objectUrl;
  }

  return;
}

function getTypeLabel({
  contentType,
  isVoiceMessage,
  fileName,
}: {
  contentType: MIME.MIMEType;
  isVoiceMessage: boolean;
  fileName: string;
}): any | undefined {
  if (GoogleChrome.isVideoTypeSupported(contentType)) {
    return (
      <span>
        <BchatIcon iconType={'replyPlay'} iconSize={16} /> {fileName || window.i18n('video')}{' '}
      </span>
    );
  }
  if (GoogleChrome.isImageTypeSupported(contentType)) {
    return (
      <span>
        <BchatIcon iconType={'replyImage'} fillRule="evenodd" clipRule="evenodd" iconSize={16} />{' '}
        {fileName || window.i18n('photo')}{' '}
      </span>
    );
  }
  if (MIME.isAudio(contentType) && isVoiceMessage) {
    return (
      <span>
        <BchatIcon iconType={'microphone'} iconSize={16} /> {window.i18n('voiceMessage')}{' '}
      </span>
    );
  }
  if (MIME.isAudio(contentType)) {
    return (
      <span>
        <BchatIcon iconType={'replyMicrophone'} iconSize={16} /> {window.i18n('audio')}{' '}
      </span>
    );
  }

  return;
}
export const QuoteIcon = (props: any) => {
  const { icon } = props;

  return (
    <div className="module-quote__icon-container">
      <div className="module-quote__icon-container__inner">
        <div className="module-quote__icon-container__circle-background">
          <div
            className={classNames(
              'module-quote__icon-container__icon',
              `module-quote__icon-container__icon--${icon}`
            )}
          />
        </div>
      </div>
    </div>
  );
};

export const QuoteImage = (props: {
  handleImageErrorBound: () => void;
  url: string;
  contentType: string;
  icon?: string;
}) => {
  const { url, icon, contentType, handleImageErrorBound } = props;
  const disableDrag = useDisableDrag();

  const { loading, urlToLoad } = useEncryptedFileFetch(url, contentType, false);
  const srcData = !loading ? urlToLoad : '';

  const iconElement = icon ? (
    <div className="module-quote__icon-container__inner">
      <div
        className={classNames(
          `module-quote__icon-container__circle-background`,
          icon && 'module-quote__icon-container__circle-background-transparent'
        )}
      >
        <div
          className={classNames(
            'module-quote__icon-container__icon',
            `module-quote__icon-container__icon--${icon}`
          )}
        />
      </div>
    </div>
  ) : null;

  return (
    <div className="module-quote__icon-container">
      <img
        src={srcData}
        alt={window.i18n('quoteThumbnailAlt')}
        onDragStart={disableDrag}
        onError={handleImageErrorBound}
      />
      {iconElement}
    </div>
  );
};

export const QuoteGenericFile = (
  props: Pick<QuotePropsWithoutListener, 'attachment' | 'isIncoming'>
) => {
  const { attachment, isIncoming } = props;

  if (!attachment) {
    return null;
  }

  const { fileName, contentType } = attachment;
  const isGenericFile =
    !GoogleChrome.isVideoTypeSupported(contentType) &&
    !GoogleChrome.isImageTypeSupported(contentType) &&
    !MIME.isAudio(contentType);

  if (!isGenericFile) {
    return null;
  }

  return (
    <div className="module-quote__generic-file">
      <div className="module-quote__generic-file__icon" />
      <div
        className={classNames(
          'module-quote__generic-file__text',
          isIncoming ? 'module-quote__generic-file__text--incoming' : null
        )}
      >
        {fileName}
      </div>
    </div>
  );
};

export const QuoteIconContainer = (
  props: Pick<QuotePropsWithoutListener, 'attachment'> & {
    handleImageErrorBound: () => void;
    imageBroken: boolean;
  }
) => {
  const { attachment, imageBroken, handleImageErrorBound } = props;

  if (!attachment) {
    return null;
  }

  const { contentType, thumbnail } = attachment;
  const objectUrl = getObjectUrl(thumbnail);

  if (GoogleChrome.isVideoTypeSupported(contentType)) {
    return objectUrl && !imageBroken ? (
      <QuoteImage
        url={objectUrl}
        contentType={MIME.IMAGE_JPEG}
        icon="play"
        handleImageErrorBound={noop}
      />
    ) : (
      <QuoteIcon icon="movie" />
    );
  }
  if (GoogleChrome.isImageTypeSupported(contentType)) {
    return objectUrl && !imageBroken ? (
      <QuoteImage
        url={objectUrl}
        contentType={contentType}
        handleImageErrorBound={handleImageErrorBound}
      />
    ) : (
      <QuoteIcon icon="image" />
    );
  }
  if (MIME.isAudio(contentType)) {
    return <QuoteIcon icon="microphone" />;
  }
  if (contentType === 'application/pdf') {
    return <QuoteIcon icon="file" />;
  }
  return null;
};

export const QuoteText = (
  props: Pick<QuotePropsWithoutListener, 'text' | 'attachment' | 'isIncoming'>
) => {
  const { text, attachment, isIncoming } = props;

  const convoId = useSelector(getSelectedConversationKey);
  const isGroup = useIsPrivate(convoId);

  if (text) {
    return (
      <div
        dir="auto"
        className={classNames(
          'module-quote__primary__text',
          isIncoming ? 'module-quote__primary__text--incoming' : null
        )}
      >
        <MessageBody text={text} disableLinks={true} disableJumbomoji={true} isGroup={isGroup} />
      </div>
    );
  }

  if (!attachment) {
    return null;
  }

  const { contentType, isVoiceMessage, fileName } = attachment;

  const typeLabel = getTypeLabel({ contentType, isVoiceMessage, fileName });
  if (typeLabel) {
    return (
      <div
        className={classNames(
          'module-quote__primary__type-label',
          isIncoming ? 'module-quote__primary__type-label--incoming' : null
        )}
      >
        {typeLabel}
      </div>
    );
  }

  return null;
};

type QuoteAuthorProps = {
  author: string;
  authorProfileName?: string;
  authorName?: string;
  isFromMe: boolean;
  isIncoming: boolean;
  showPubkeyForAuthor?: boolean;
};

const QuoteAuthor = (props: QuoteAuthorProps) => {
  const { authorProfileName, author, authorName, isFromMe, isIncoming } = props;

  return (
    <div
      className={classNames(
        'module-quote__primary__author',
        isIncoming ? 'module-quote__primary__author--incoming' : null
      )}
    >
      {isFromMe ? (
        window.i18n('you')
      ) : (
        <ContactName
          pubkey={PubKey.shorten(author)}
          name={authorName}
          profileName={authorProfileName}
          compact={true}
          shouldShowPubkey={Boolean(props.showPubkeyForAuthor)}
        />
      )}
    </div>
  );
};

export const QuoteReferenceWarning = (
  props: Pick<QuotePropsWithoutListener, 'isIncoming' | 'referencedMessageNotFound'>
) => {
  const { isIncoming, referencedMessageNotFound } = props;

  if (!referencedMessageNotFound) {
    return null;
  }

  return (
    <div
      className={classNames(
        'module-quote__reference-warning',
        isIncoming ? 'module-quote__reference-warning--incoming' : null
      )}
    >
      <div
        className={classNames(
          'module-quote__reference-warning__icon',
          isIncoming ? 'module-quote__reference-warning__icon--incoming' : null
        )}
      />
      <div
        className={classNames(
          'module-quote__reference-warning__text',
          isIncoming ? 'module-quote__reference-warning__text--incoming' : null
        )}
      >
        {window.i18n('originalMessageNotFound')}
      </div>
    </div>
  );
};

export const Quote = (props: QuotePropsWithListener) => {
  const [imageBroken, setImageBroken] = useState(false);
  const handleImageErrorBound = () => {
    setImageBroken(true);
  };

  const isPublic = useSelector(isPublicGroupConversation);

  if (!validateQuote(props)) {
    return null;
  }

  const {
    isIncoming,
    referencedMessageNotFound,
    attachment,
    text,
    isSharedContact,
    onClick,
  } = props;

  // a reply to a code message: the code itself (Figma 6731:5862 sent / 6731:6183 received)
  const quotedCode = !attachment && !isSharedContact ? getQuotedCode(text) : null;
  if (quotedCode) {
    return (
      <div className={classNames('module-quote-container')}>
        <div
          onClick={onClick}
          role="button"
          className={classNames(
            'module-quote',
            'module-quote--code',
            isIncoming ? 'module-quote--incoming' : 'module-quote--outgoing',
            !onClick ? 'module-quote--no-click' : null,
            referencedMessageNotFound ? 'module-quote--with-reference-warning' : null
          )}
        >
          <div className="quote-bar-wrap">
            <VerticalLine isIncoming={isIncoming} className="quote-bar" />
          </div>
          <div className="module-quote__primary">
            <div className="quoted-code__head">
              <QuoteAuthor
                authorName={props.authorName}
                author={props.sender}
                authorProfileName={props.authorProfileName}
                isFromMe={props.isFromMe}
                isIncoming={props.isIncoming}
                showPubkeyForAuthor={isPublic}
              />
              <QuotedCodeChip />
            </div>
            <div className="quoted-code__body">
              <QuotedCodeLines lines={quotedCode} />
              <QuotedCodeMore lines={quotedCode} />
            </div>
          </div>
        </div>
        <QuoteReferenceWarning
          isIncoming={isIncoming}
          referencedMessageNotFound={referencedMessageNotFound}
        />
      </div>
    );
  }

  return (
    <div className={classNames('module-quote-container')}>
      <div
        onClick={onClick}
        role="button"
        className={classNames(
          'module-quote',
          isIncoming ? 'module-quote--incoming' : 'module-quote--outgoing',
          !onClick ? 'module-quote--no-click' : null,
          referencedMessageNotFound ? 'module-quote--with-reference-warning' : null
        )}
      >
        <div className="quote-bar-wrap">
          <VerticalLine isIncoming={isIncoming} className="quote-bar" />
        </div>
        <div className="module-quote__primary">
          <QuoteAuthor
            authorName={props.authorName}
            author={props.sender}
            authorProfileName={props.authorProfileName}
            isFromMe={props.isFromMe}
            isIncoming={props.isIncoming}
            showPubkeyForAuthor={isPublic}
          />
          <QuoteGenericFile {...props} />
          <Flex container={true} width='261px'>
            {isSharedContact && (
              <span className='module-quote__primary__icon'>
                <BchatIcon
                  iconType={'avatarOutline'}
                  iconSize={11}
                  strokeColor={isIncoming ? 'var(--color-text)':'var(--pal-t-f0f0f0)'}
                  iconColor={isIncoming?'var(--color-text)':'var(--pal-t-f0f0f0)'}
                  strokeWidth={'1px'}
                />
              </span>
            )}
            <QuoteText isIncoming={isIncoming} text={validateForBrokenFormat(text||'')} attachment={attachment} />
          </Flex>
        </div>
        <QuoteIconContainer
          attachment={attachment}
          handleImageErrorBound={handleImageErrorBound}
          imageBroken={imageBroken}
        />
      </div>
      <QuoteReferenceWarning
        isIncoming={isIncoming}
        referencedMessageNotFound={referencedMessageNotFound}
      />
    </div>
  );
};

type VerticalLineProps = {
  isIncoming: boolean;
};
const VerticalLine = styled.div<VerticalLineProps>`
  width: 5px;
  background-color: ${props =>
    props.isIncoming ? 'var(--color-untrusted-vertical-bar)' : 'var(--pal-t-f0f0f0)'};
  height: 100%;
  border-radius: 10px;
`;
