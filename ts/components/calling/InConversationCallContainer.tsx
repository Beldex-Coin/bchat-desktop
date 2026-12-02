import {  useSelector } from 'react-redux';
import  { useEffect, useRef, useState } from 'react';

import styled from 'styled-components';
import { CallManager, UserUtils } from '../../bchat/utils';
import {
  getCallIsInFullScreen,
  getCallWithFocusedConvoIsOffering,
  getCallWithFocusedConvosIsConnected,
  getCallWithFocusedConvosIsConnecting,
  getHasOngoingCallWithFocusedConvo,
  getHasOngoingCallWithPubkey,
  
} from '../../state/selectors/call';
import { StyledVideoElement } from './DraggableCallContainer';
import { Avatar, AvatarSize } from '../avatar/Avatar';

import { useVideoCallEventsListener } from '../../hooks/useVideoEventListener';
import { useModuloWithTripleDots } from '../../hooks/useModuloWithTripleDots';
import { CallWindowControls } from './CallButtons';
 import { DEVICE_DISABLED_DEVICE_ID } from '../../bchat/utils/calling/CallManager';
import useInterval from 'react-use/lib/useInterval';
import moment from 'moment';
import { BchatSpinner } from '../basic/BchatSpinner';
import { getSelectedConversation } from '../../state/selectors/conversations';
import { getConversationController } from '../../bchat/conversations';
import { BchatIcon, BchatIconButton } from '../icon';
import classNames from 'classnames';


export const CenteredAvatarInConversation = styled.div<{
  isCallModalExpandView?: boolean;
  isNeedBgColor?: boolean;
  avatarBgColor?:string;
  isFullScreen?:boolean;
}>`
 

  display: flex;
  align-items: center;
  width: ${props => (props.isFullScreen?'unset':props.isCallModalExpandView ? '250px' : '180px')};
  flex-direction: column;

  margin-inline-start: ${props => (props.isNeedBgColor ? 'auto' : 'unset')};
  background-color: ${props => (props.isNeedBgColor ? props.avatarBgColor : 'unset')};
  border-radius: ${props => (props.isNeedBgColor ? '16px' : 'unset')};
  padding: ${props => (props.isNeedBgColor ? '31px 0 9px' : 'unset')};
`;
export const UserNameTxt = styled.div`
  font-size: 20px;
  height: 55px;
  width: 158px;
  text-align: center;
`;

export const StyledCenteredLabel = styled.div`
  font-size: 16px;
`;

const StyledVideoCallLabel = styled.div`
  font-size: 14px;
  color: white;
  z-index: 99;
`;
type RingingLabelProps = {
  isOutSideInConvo?: boolean;
};

export const RingingLabel = ({ isOutSideInConvo }: RingingLabelProps) => {
  const ongoingCallWithFocusedIsRinging = useSelector(getCallWithFocusedConvoIsOffering);
  const modulatedStr = isOutSideInConvo
    ? window.i18n('ringing')
    : useModuloWithTripleDots(window.i18n('ringing'), 3, 1000);
  if (!ongoingCallWithFocusedIsRinging) {
    return null;
  }
  return <StyledCenteredLabel className="call-status call-status--pending">{modulatedStr}</StyledCenteredLabel>;
};

export const ConnectingLabel = () => {
  const ongoingCallWithFocusedIsConnecting = useSelector(getCallWithFocusedConvosIsConnecting);

  const modulatedStr = useModuloWithTripleDots(window.i18n('establishingConnection'), 3, 1000);
  if (!ongoingCallWithFocusedIsConnecting) {
    return null;
  }

  return <StyledCenteredLabel className="call-status call-status--pending">{modulatedStr}</StyledCenteredLabel>;
};

export const DurationLabel = (props: { isVideoCall?: boolean; isDraggable?: boolean }) => {
  const [callDuration, setCallDuration] = useState<undefined | number>(undefined);
  const ongoingCallWithFocusedIsConnected = useSelector(getCallWithFocusedConvosIsConnected);
  const { isVideoCall, isDraggable } = props;

  useInterval(() => {
    const duration = CallManager.getCurrentCallDuration();
    if (duration) {
      setCallDuration(duration);
    }
  }, 100);

  if (!ongoingCallWithFocusedIsConnected || !callDuration || callDuration < 0) {
    return null;
  }

  const ms = callDuration * 1000;
  const d = moment.duration(ms);

    const hours = Math.floor(d.asHours());
  const dateString = (hours > 0 ? `${hours}:` : '') + moment.utc(ms).format('mm:ss');
  if (isDraggable && isVideoCall) {
    return <StyledVideoCallLabel>{dateString}</StyledVideoCallLabel>;
  }
  return <StyledCenteredLabel className="call-status">{dateString}</StyledCenteredLabel>;
};

const StyledSpinner = styled.div<{ fullWidth: boolean }>`
  height: 100%;
  width: ${props => (props.fullWidth ? '100%' : '50%')};
  display: flex;
  justify-content: center;
  align-items: center;
  position: absolute;
  z-index: -1;
`;

export const VideoLoadingSpinner = (props: { fullWidth: boolean }) => {
  return (
    <StyledSpinner fullWidth={props.fullWidth}>
      <BchatSpinner loading={true} />
    </StyledSpinner>
  );
};

const CallMuteMark = ({ className }: { className?: string }) => (
  <span className={classNames('call-card__mute', className)} aria-hidden="true">
    <BchatIcon iconType="micSlash" iconSize={18} iconColor="currentColor" />
  </span>
);

export const InConversationCallContainer = () => {
  const isInFullScreen = useSelector(getCallIsInFullScreen);

  const ongoingCallPubkey = useSelector(getHasOngoingCallWithPubkey);
  const ongoingCallWithFocused = useSelector(getHasOngoingCallWithFocusedConvo);
  const selectedConversation = useSelector(getSelectedConversation);
  const videoRefRemote = useRef<HTMLVideoElement>(null);
  const videoRefLocal = useRef<HTMLVideoElement>(null);
  const ourPubkey = UserUtils.getOurPubKeyStrFromCache();
  const conversation = getConversationController().get(ourPubkey);

  const [isCallModalExpandView, setIsCallModalExpandView] = useState(false);

  const {
    currentConnectedAudioInputs,
    currentConnectedCameras,
    currentConnectedAudioOutputs,
    currentSelectedAudioOutput,
    localStream,
    localStreamVideoIsMuted,
    remoteStream,
    remoteStreamVideoIsMuted,
    isAudioMuted,
    isAudioOutputMuted,
    remoteAudioIsMuted,
  } = useVideoCallEventsListener('InConversationCallContainer', true);
  // the mic-off marks only once the call is connected: while it rings / connects the microphones
  // aren't live yet, so a mark there would be wrong
  const isCallConnected = useSelector(getCallWithFocusedConvosIsConnected);
  const showRemoteMute = isCallConnected && remoteAudioIsMuted;
  const showLocalMute = isCallConnected && isAudioMuted;

  if (videoRefRemote?.current && videoRefLocal?.current) {
    if (videoRefRemote.current.srcObject !== remoteStream) {
      videoRefRemote.current.srcObject = remoteStream;
    }

    if (videoRefLocal.current.srcObject !== localStream) {
      videoRefLocal.current.srcObject = localStream;
    }

    if (videoRefRemote.current) {
      if (currentSelectedAudioOutput === DEVICE_DISABLED_DEVICE_ID) {
        videoRefRemote.current.muted = true;
      } else {
        void (videoRefRemote.current as any)?.setSinkId(currentSelectedAudioOutput);
        videoRefRemote.current.muted = false;
      }
    }
  }
  useEffect(() => {
    if (videoRefRemote?.current && videoRefLocal?.current) {
      videoRefRemote.current.srcObject = remoteStream;
      videoRefLocal.current.srcObject = localStream;

    }
  }, [ remoteStream, videoRefRemote, videoRefLocal]);

  if (isInFullScreen && videoRefRemote.current) {
    // disable this video element so the one in fullscreen is the only one playing audio
    videoRefRemote.current.muted = true;
  }

  if (!ongoingCallWithFocused || !ongoingCallPubkey) {
    return null;
  }
  const validateMemberName = (memberName: any) => {
    if (memberName == selectedConversation?.id) {
      let staringTwoString = memberName.substring(0, 2);
      let lastString = memberName.substring(58, 66);
      return `${staringTwoString}...${lastString}`;
    }
    return memberName;
  };

  const hasRemoteVideo = !remoteStreamVideoIsMuted;
  const hasLocalVideo = !localStreamVideoIsMuted;
  const remoteName = validateMemberName(
    selectedConversation?.profileName || selectedConversation?.id
  );

  return (
    <div
      className={classNames(
        'call-card',
        isCallModalExpandView ? 'call-card--expanded' : 'call-card--compact',
        hasRemoteVideo && 'call-card--remote-video',
        hasLocalVideo && 'call-card--local-video'
      )}
    >
      <div className="call-card__toggle">
        <BchatIconButton
          iconType={isCallModalExpandView ? 'callCardCompress' : 'callCardExpand'}
          iconSize={isCallModalExpandView ? 26 : 24}
          onClick={() => setIsCallModalExpandView(!isCallModalExpandView)}
        />
      </div>
      <div className="call-card__stage">
        <StyledVideoElement
          className="call-card__remote-video"
          ref={videoRefRemote}
          autoPlay={true}
          isVideoMuted={remoteStreamVideoIsMuted}
        />
        {hasRemoteVideo && showRemoteMute && (
          <CallMuteMark className="call-card__mute--remote-video" />
        )}
        {!hasRemoteVideo && (
          <div className="call-card__person call-card__person--remote">
            <span className="call-card__avatar">
              <Avatar
                size={AvatarSize.XL}
                pubkey={ongoingCallPubkey}
                isBnsHolder={selectedConversation?.isBnsHolder}
              />
              {showRemoteMute && <CallMuteMark />}
            </span>
            <div className="call-card__name">{remoteName}</div>
          </div>
        )}
        <div className="call-card__self">
          <StyledVideoElement
            ref={videoRefLocal}
            autoPlay={true}
            muted={true}
            isVideoMuted={localStreamVideoIsMuted}
          />
          {hasLocalVideo && showLocalMute && <CallMuteMark className="call-card__mute--tile" />}
          {!hasLocalVideo && (
            <div className="call-card__person">
              <span className="call-card__avatar">
                <Avatar
                  size={AvatarSize.XL}
                  pubkey={ourPubkey}
                  isBnsHolder={conversation?.attributes?.isBnsHolder}
                />
                {showLocalMute && <CallMuteMark />}
              </span>
              <div className="call-card__name">
                {validateMemberName(conversation.attributes.profileName)}
              </div>
            </div>
          )}
        </div>
      </div>
      <CallWindowControls
        currentConnectedAudioInputs={currentConnectedAudioInputs}
        currentConnectedCameras={currentConnectedCameras}
        isAudioMuted={isAudioMuted}
        currentConnectedAudioOutputs={currentConnectedAudioOutputs}
        isAudioOutputMuted={isAudioOutputMuted}
        localStreamVideoIsMuted={localStreamVideoIsMuted}
        remoteStreamVideoIsMuted={remoteStreamVideoIsMuted}
        isFullScreen={isInFullScreen}
        selectedName={remoteName}
        isCallModalExpandView={isCallModalExpandView}
        onToggleExpand={() => setIsCallModalExpandView(!isCallModalExpandView)}
      />
    </div>
  );
};
