import  { useEffect } from 'react';
import {useSelector } from 'react-redux';

import styled from 'styled-components';
import { useConversationBnsHolder, useConversationUsername } from '../../hooks/useParamSelector';
import { ed25519Str } from '../../bchat/onions/onionPath';
import { CallManager } from '../../bchat/utils';
import { callTimeoutMs } from '../../bchat/utils/calling/CallManager';
import { getHasIncomingCall, getHasIncomingCallFrom } from '../../state/selectors/call';
import { Avatar, AvatarSize } from '../avatar/Avatar';
import { BchatIcon } from '../icon';
import { useModuloWithTripleDots } from '../../hooks/useModuloWithTripleDots';


export const CallWindow = styled.div`
  position: absolute;
  z-index: 9;
  padding: 1rem;
  top: 50vh;
  left: 50vw;
  transform: translate(-50%, -50%);
  display: flex;
  flex-direction: column;
  background-color:var(--color-hop-bg);
  border: var(--bchat-border);
`;

export const IncomingCallDialog = () => {
  const hasIncomingCall = useSelector(getHasIncomingCall);
  const incomingCallFromPubkey = useSelector(getHasIncomingCallFrom);
  const isBnsHolder = useConversationBnsHolder(incomingCallFromPubkey);
  const modulatedVoiceStr = useModuloWithTripleDots(window.i18n('incomingVoiceCall'), 3, 1000);

  useEffect(() => {
    let timeout: NodeJS.Timeout;
    if (incomingCallFromPubkey) {
      timeout = global.setTimeout(async () => {
        if (incomingCallFromPubkey) {
          window.log.info(
            `call missed with ${ed25519Str(
              incomingCallFromPubkey
            )} as the dialog was not interacted with for ${callTimeoutMs} ms`
          );
          await CallManager.USER_rejectIncomingCallRequest(incomingCallFromPubkey);
        }
      }, callTimeoutMs);
    }

    return () => {
      if (timeout) {
        global.clearTimeout(timeout);
      }
    };
  }, [incomingCallFromPubkey]);

  //#region input handlers
  const handleAcceptIncomingCall = async () => {
    if (incomingCallFromPubkey) {
      await CallManager.USER_acceptIncomingCallRequest(incomingCallFromPubkey);
    }
  };

  const handleDeclineIncomingCall = async () => {
    // close the modal
    if (incomingCallFromPubkey) {
      await CallManager.USER_rejectIncomingCallRequest(incomingCallFromPubkey);
    }
  };
  const from = useConversationUsername(incomingCallFromPubkey);

  if (!hasIncomingCall || !incomingCallFromPubkey) {
     return null;
  }
  return (
    <div className="bchat-dialog modal">
      <div className="bchat-modal incoming-call incoming-call--card">
        <button
          type="button"
          className="close-square"
          onClick={handleDeclineIncomingCall}
          aria-label={window.i18n('close')}
        >
          <BchatIcon
            iconType="x"
            iconSize={11}
            iconColor="var(--pal-t-0b0b0b)"
            fillRule="evenodd"
            clipRule="evenodd"
          />
        </button>
        <div className="incoming-call__avatar">
          <Avatar size={AvatarSize.XL} pubkey={incomingCallFromPubkey} isBnsHolder={isBnsHolder} />
        </div>
        <div className="incoming-call__name">{from}</div>
        <div className="incoming-call__status">{modulatedVoiceStr}</div>
        <div className="incoming-call__actions">
          <div
            className="hangingBtn hangingBtn--decline"
            role="button"
            aria-label={window.i18n('reject')}
            onClick={handleDeclineIncomingCall}
          >
            <span className="call-label">{window.i18n('reject')}</span>
          </div>
          <div
            className="hangingBtn hangingBtn--accept"
            role="button"
            aria-label={window.i18n('accept')}
            onClick={handleAcceptIncomingCall}
          >
            <span className="call-label">{window.i18n('accept')}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
