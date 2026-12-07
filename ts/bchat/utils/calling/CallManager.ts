import _ from 'lodash';
import { createElement } from 'react';
import { MessageUtils, ToastUtils, UserUtils } from '..';
import { SignalService } from '../../../protobuf';
import { openConversationWithMessages } from '../../../state/ducks/conversations';
import {
  answerCall,
  callConnected,
  callReconnecting,
  CallStatusEnum,
  endCall,
  incomingCall,
  setFullScreenCall,
  startingCallWith,
} from '../../../state/ducks/call';
import { getConversationController } from '../../conversations';
import { CallMessage } from '../../messages/outgoing/controlMessage/CallMessage';
import { ed25519Str } from '../../onions/onionPath';
import { PubKey } from '../../types';

import { v4 as uuidv4 } from 'uuid';
import { getIsRinging } from '../RingingManager';
import { getBlackSilenceMediaStream } from './Silence';
import { getMessageQueue } from '../..';
import { MessageSender } from '../../sending';
import { DURATION } from '../../constants';
import { hasConversationOutgoingMessage } from '../../../data/data';
import {
  BchatSettingCategory,
  getCallMediaPermissionsSettings,
} from '../../../components/settings/BchatSettings';
import { PnServer } from '../../apis/push_notification_api';
import { getNowWithNetworkOffset } from '../../apis/snode_api/SNodeAPI';
import { approveConvoAndSendResponse } from '../../../interactions/conversationInteractions';
import { updateConfirmModal } from '../../../state/ducks/modalDialog';
import { BchatButtonColor } from '../../../components/basic/BchatButton';
import MissedCallIcon from '../../../components/icon/MissedCallIcon';
import { missedCallPermissionHtml } from './missedCallMessage';

import {
  SectionType,
  showLeftPaneSection,
  showSettingsSection,
} from '../../../state/ducks/section';
import moment from 'moment';
import { openCallHistory } from '../../../state/ducks/callHistory';

export type InputItem = { deviceId: string; label: string };

export const callTimeoutMs = 60000;

// Mid-call reconnection tuning. Mirrors bchat-android's WebRtcCallService
// (RECONNECT_SECONDS / TIMEOUT_SECONDS): when an established call's connection drops, the caller
// retries every RECONNECT_INTERVAL_MS, and either side gives up and hangs up automatically once
// RECONNECT_TIME_LIMIT_MS has passed since the drop - instead of the call silently dying, or the
// "Reconnecting..." UI staying up forever with nothing actually happening.
//
// There is deliberately only ONE time limit here, not a separate "how many attempts" budget that
// is expected to fit inside it. An earlier version used a fixed attempt count (5, at
// RECONNECT_INTERVAL_MS apart) as the caller's stopping condition, sized to *usually* finish
// before the give-up watchdog fired 30s after the drop. In practice each attempt does a real
// network round trip (createOfferAndSendIt), which is not instant, so the attempt loop could run
// past the watchdog's deadline - the caller would keep trying (and the callee would have already
// hung up and sent END_CALL, wasting those last tries) because nothing in the attempt loop itself
// was actually bounded by the same deadline the watchdog uses; the two were only related by an
// assumption (5 * 5s < 30s) that real network latency could - and did - break.
// reconnectDeadlineAt below is the single shared deadline both the caller's attempt loop and
// scheduleReconnectGiveUp() are computed against, on both sides, so there is exactly one place
// that decides when reconnecting is over.
const RECONNECT_INTERVAL_MS = 5000; // how often the caller retries (Android: RECONNECT_SECONDS = 5)
const RECONNECT_TIME_LIMIT_MS = 30000; // shared deadline before we hang up (Android: TIMEOUT_SECONDS = 30)

/**
 * This uuid is set only once we accepted a call or started one.
 */
let currentCallUUID: string | undefined;

let currentCallStartTimestamp: number | undefined;

/**
 * True once the current call has reached 'connected' at least once. Kept separate from
 * currentCallStartTimestamp so that "has this call ever connected" doesn't depend on the timer.
 */
let currentCallHasConnected = false;

let weAreCallerOnCurrentCall: boolean | undefined;

const rejectedCallUUIDS: Set<string> = new Set();

export type CallManagerOptionsType = {
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  camerasList: Array<InputItem>;
  audioInputsList: Array<InputItem>;
  audioOutputsList: Array<InputItem>;
  isLocalVideoStreamMuted: boolean;
  isRemoteVideoStreamMuted: boolean;
  /** the other side has turned their microphone off (sent over the data channel) */
  isRemoteAudioMuted: boolean;
  isAudioMuted: boolean;
  currentSelectedAudioOutput: string;
};

export type CallManagerListener = ((options: CallManagerOptionsType) => void) | null;
const videoEventsListeners: Array<{ id: string; listener: CallManagerListener }> = [];

function callVideoListeners() {
  if (videoEventsListeners.length) {
    videoEventsListeners.forEach(item => {
      item.listener?.({
        localStream,
        remoteStream,
        camerasList,
        audioInputsList,
        audioOutputsList,
        isRemoteVideoStreamMuted: remoteVideoStreamIsMuted,
        isRemoteAudioMuted: remoteAudioIsMuted,
        isLocalVideoStreamMuted: selectedCameraId === DEVICE_DISABLED_DEVICE_ID,
        isAudioMuted: selectedAudioInputId === DEVICE_DISABLED_DEVICE_ID,
        currentSelectedAudioOutput: selectedAudioOutputId,
      });
    });
  }
}

export function addVideoEventsListener(uniqueId: string, listener: CallManagerListener) {
  const indexFound = videoEventsListeners.findIndex(m => m.id === uniqueId);
  if (indexFound === -1) {
    videoEventsListeners.push({ id: uniqueId, listener });
  } else {
    videoEventsListeners[indexFound].listener = listener;
  }
  callVideoListeners();
}

export function removeVideoEventsListener(uniqueId: string) {
  const indexFound = videoEventsListeners.findIndex(m => m.id === uniqueId);
  if (indexFound !== -1) {
    videoEventsListeners.splice(indexFound);
  }
  callVideoListeners();
}

type CachedCallMessageType = {
  type: SignalService.CallMessage.Type;
  sdps: Array<string>;
  sdpMLineIndexes: Array<number>;
  sdpMids: Array<string>;
  uuid: string;
  timestamp: number;
};

/**
 * This field stores all the details received about a specific call with the same uuid. It is a per pubkey and per call cache.
 */
const callCache = new Map<string, Map<string, Array<CachedCallMessageType>>>();

let peerConnection: RTCPeerConnection | null;
let dataChannel: RTCDataChannel | null;
let remoteStream: MediaStream | null;
let localStream: MediaStream | null;
let remoteVideoStreamIsMuted = true;
// apps that don't send their microphone state count as unmuted
let remoteAudioIsMuted = false;

export const DEVICE_DISABLED_DEVICE_ID = 'off';

let makingOffer = false;
let ignoreOffer = false;
let isSettingRemoteAnswerPending = false;
let lastOutgoingOfferTimestamp = -Infinity;

// Mid-call reconnection state (see RECONNECT_* constants above). reconnectDeadlineAt, the attempt
// counter and the two timers only ever apply to the current call; they're reset whenever the
// connection comes back, and implicitly abandoned by closeVideoCall() ending the call (a stale
// timer firing after that just no-ops, guarded by currentCallUUID/peerConnection checks below).
//
// reconnectDeadlineAt is set once, when startReconnectFlow() first runs for a given drop, to
// Date.now() + RECONNECT_TIME_LIMIT_MS - a fixed point in time, not a duration. Both
// scheduleReconnectGiveUp() and the caller's attempt loop (scheduleNextCallerAttempt /
// attemptCallerReconnect) read this same value to decide how much time is left, instead of each
// independently counting down its own RECONNECT_TIME_LIMIT_MS from whenever it happens to run.
// That's what keeps them from drifting apart: whether scheduleReconnectGiveUp() is (re-)invoked
// once or several times, it always targets the one shared deadline rather than restarting a fresh
// countdown, and the attempt loop stops scheduling more attempts once that same deadline is close
// rather than after some fixed number of attempts that merely assumed it would fit in time.
let reconnectAttemptCount = 0;
let reconnectDeadlineAt: number | undefined;
let reconnectRetryTimer: ReturnType<typeof global.setTimeout> | null = null;
let reconnectGiveUpTimer: ReturnType<typeof global.setTimeout> | null = null;
let reconnectInProgress = false;

/**
 * This array holds all of the ice servers BChat can contact.
 * They are all contacted at the same time, so before triggering the request, we get only a subset of those, randomly
 */

const iceServersFullArray = [
  {
    urls: 'communication.beldex.io',
    username: 'Bchat',
    credential: 'Bchat@123',
  },
  {
    urls: 'communication1.beldex.io',
    username: 'Bchat1',
    credential: 'Bchat@123',
  },
  {
    urls: 'communication2.beldex.io',
    username: 'Bchat',
    credential: 'Bchat@123',
  },
  {
    urls: 'communication3.beldex.io',
    username: 'Bchat',
    credential: 'Bchat@123',
  }
];



const configuration: RTCConfiguration = {
  bundlePolicy: 'max-bundle',
  rtcpMuxPolicy: 'require',
  // iceTransportPolicy: 'relay', // for now, this cause the connection to break after 30-40 sec if we enable this
};

let selectedCameraId: string = DEVICE_DISABLED_DEVICE_ID;
let selectedAudioInputId: string = DEVICE_DISABLED_DEVICE_ID;
let selectedAudioOutputId: string = DEVICE_DISABLED_DEVICE_ID;
let camerasList: Array<InputItem> = [];
let audioInputsList: Array<InputItem> = [];
let audioOutputsList: Array<InputItem> = [];

async function getConnectedDevices(type: 'videoinput' | 'audioinput' | 'audiooutput') {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.filter(device => device.kind === type);
}

// Listen for changes to media devices and update the list accordingly

if (typeof navigator !== 'undefined') {
  // eslint-disable-next-line @typescript-eslint/no-misused-promises
  navigator?.mediaDevices?.addEventListener('devicechange', async () => {
    await updateConnectedDevices();
    callVideoListeners();
  });
}

async function updateConnectedDevices() {
  // Get the set of cameras connected
  const videoCameras = await getConnectedDevices('videoinput');

  camerasList = videoCameras.map(m => ({
    deviceId: m.deviceId,
    label: m.label,
  }));

  // Get the set of audio inputs connected
  const audiosInput = await getConnectedDevices('audioinput');
  audioInputsList = audiosInput.map(m => ({
    deviceId: m.deviceId,
    label: m.label,
  }));

  // Get the set of audio outputs connected
  const audiosOutput = await getConnectedDevices('audiooutput');
  audioOutputsList = audiosOutput.map(m => ({
    deviceId: m.deviceId,
    label: m.label,
  }));
}

function sendVideoStatusViaDataChannel() {
  const videoEnabledLocally = selectedCameraId !== DEVICE_DISABLED_DEVICE_ID;
  // with the microphone's state, so the other side can show a mute mark on our tile
  const audioEnabledLocally = selectedAudioInputId !== DEVICE_DISABLED_DEVICE_ID;
  const stringToSend = JSON.stringify({
    video: videoEnabledLocally,
    audio: audioEnabledLocally,
  });
  if (dataChannel && dataChannel.readyState === 'open') {
    dataChannel?.send(stringToSend);
  }
}

function sendHangupViaDataChannel() {
  const stringToSend = JSON.stringify({
    hangup: true,
  });
  if (dataChannel && dataChannel.readyState === 'open') {
    dataChannel?.send(stringToSend);
  }
}

export async function selectCameraByDeviceId(cameraDeviceId: string) {
  if (cameraDeviceId === DEVICE_DISABLED_DEVICE_ID) {
    selectedCameraId = DEVICE_DISABLED_DEVICE_ID;

    const sender = peerConnection?.getSenders().find(s => {
      return s.track?.kind === 'video';
    });
    if (sender?.track) {
      sender.track.enabled = false;
    }

    // do the same changes locally
    localStream?.getVideoTracks().forEach(t => {
      t.stop();
      localStream?.removeTrack(t);
    });
    localStream?.addTrack(getBlackSilenceMediaStream().getVideoTracks()[0]);

    sendVideoStatusViaDataChannel();
    callVideoListeners();
    return;
  }
  if (camerasList.some(m => m.deviceId === cameraDeviceId)) {
    selectedCameraId = cameraDeviceId;

    const devicesConfig = {
      video: {
        deviceId: selectedCameraId ? { exact: selectedCameraId } : undefined,
      },
    };

    try {
      const newVideoStream = await navigator.mediaDevices.getUserMedia(devicesConfig);
      const videoTrack = newVideoStream.getVideoTracks()[0];

      if (!peerConnection) {
        throw new Error('cannot selectCameraByDeviceId without a peer connection');
      }

      window.log.info('replacing video track');
      const videoSender = peerConnection
        .getTransceivers()
        .find(t => t.sender.track?.kind === 'video')?.sender;

      videoTrack.enabled = true;
      if (videoSender) {
        await videoSender.replaceTrack(videoTrack);
      } else {
        throw new Error(
          'We should always have a videoSender as we are using a black video when no camera are in use'
        );
      }

      // do the same changes locally
      localStream?.getVideoTracks().forEach(t => {
        t.stop();
        localStream?.removeTrack(t);
      });
      localStream?.addTrack(videoTrack);

      sendVideoStatusViaDataChannel();
      callVideoListeners();
    } catch (e) {
      window.log.warn('selectCameraByDeviceId failed with', e.message);
      ToastUtils.pushToastError('selectCamera', e.message);
      callVideoListeners();
    }
  }
}

export async function selectAudioInputByDeviceId(audioInputDeviceId: string) {
  if (audioInputDeviceId === DEVICE_DISABLED_DEVICE_ID) {
    selectedAudioInputId = audioInputDeviceId;

    const sender = peerConnection?.getSenders().find(s => {
      return s.track?.kind === 'audio';
    });
    if (sender?.track) {
      sender.track.enabled = false;
    }
    const silence = getBlackSilenceMediaStream().getAudioTracks()[0];
    void sender?.replaceTrack(silence);
    // sender?.replaceTrack(silence);
    // do the same changes locally
    localStream?.getAudioTracks().forEach(t => {
      t.stop();
      localStream?.removeTrack(t);
    });
    localStream?.addTrack(getBlackSilenceMediaStream().getAudioTracks()[0]);
    sendVideoStatusViaDataChannel();
    callVideoListeners();
    return;
  }
  if (audioInputsList.some(m => m.deviceId === audioInputDeviceId)) {
    selectedAudioInputId = audioInputDeviceId;
    sendVideoStatusViaDataChannel();

    const devicesConfig = {
      audio: {
        deviceId: selectedAudioInputId ? { exact: selectedAudioInputId } : undefined,
      },
    };

    try {
      const newAudioStream = await navigator.mediaDevices.getUserMedia(devicesConfig);

      const audioTrack = newAudioStream.getAudioTracks()[0];
      if (!peerConnection) {
        throw new Error('cannot selectAudioInputByDeviceId without a peer connection');
      }
      const audioSender = peerConnection.getSenders().find(s => {
        return s.track?.kind === audioTrack.kind;
      });
      window.log.info('replacing audio track');
      // we actually do not need to toggle the track here, as toggling it here unmuted here locally (so we start to hear ourselves)
      // do the same changes locally
      localStream?.getAudioTracks().forEach(t => {
        t.stop();
        localStream?.removeTrack(t);
      });
      if (audioSender) {
        await audioSender.replaceTrack(audioTrack);
      } else {
        throw new Error('Failed to get sender for selectAudioInputByDeviceId ');
      }
    } catch (e) {
      window.log.warn('selectAudioInputByDeviceId failed with', e.message);
    }

    callVideoListeners();
  }
}

export async function selectAudioOutputByDeviceId(audioOutputDeviceId: string) {
  if (audioOutputDeviceId === DEVICE_DISABLED_DEVICE_ID) {
    selectedAudioOutputId = audioOutputDeviceId;

    callVideoListeners();
    return;
  }
  if (audioOutputsList.some(m => m.deviceId === audioOutputDeviceId)) {
    selectedAudioOutputId = audioOutputDeviceId;

    callVideoListeners();
  }
}

async function createOfferAndSendIt(recipient: string, attempts?: number) {
  try {
    makingOffer = true;
    window.log.info('got createOfferAndSendIt event. creating offer');
    await (peerConnection as any)?.setLocalDescription();
    const offer = peerConnection?.localDescription;
    if (!offer) {
      throw new Error('Could not create an offer');
    }

    if (!currentCallUUID) {
      window.log.warn('cannot send offer without a currentCallUUID');
      throw new Error('cannot send offer without a currentCallUUID');
    }

    if (offer && offer.sdp) {
      const lines = offer.sdp.split(/\r?\n/);
      const lineWithFtmpIndex = lines.findIndex(f => f.startsWith('a=fmtp:111'));
      const partBeforeComma = lines[lineWithFtmpIndex].split(';');
      lines[lineWithFtmpIndex] = `${partBeforeComma[0]};cbr=1`;
      let overridenSdps = lines.join('\n');
      overridenSdps = overridenSdps.replace(
        // eslint-disable-next-line prefer-regex-literals
        new RegExp('.+urn:ietf:params:rtp-hdrext:ssrc-audio-level.*\\r?\\n'),
        ''
      );

      const offerMessage = new CallMessage({
        timestamp: Date.now(),
        type: SignalService.CallMessage.Type.OFFER,
        sdps: [overridenSdps],
        uuid: currentCallUUID,
      });

      window.log.info(`sending '${offer.type}'' with callUUID: ${currentCallUUID}`);
      const negotiationOfferSendResult = await getMessageQueue().sendToPubKeyNonDurably(
        PubKey.cast(recipient),
        offerMessage,
        attempts
      );
      if (typeof negotiationOfferSendResult === 'number') {
        // window.log?.warn('setting last sent timestamp');
        lastOutgoingOfferTimestamp = negotiationOfferSendResult;
      }
    }
  } catch (err) {
    window.log?.error(`Error createOfferAndSendIt ${err}`);
  } finally {
    makingOffer = false;
  }
}

function handleIceCandidates(event: RTCPeerConnectionIceEvent, pubkey: string) {
  if (event.candidate) {
    iceCandidates.push(event.candidate);
    void iceSenderDebouncer(pubkey);
  }
}

async function openMediaDevicesAndAddTracks() {
  try {
    await updateConnectedDevices();

    if (!audioInputsList.length) {
      ToastUtils.pushNoAudioInputFound();
      return;
    }

    selectedAudioInputId = DEVICE_DISABLED_DEVICE_ID; //audioInputsList[0].deviceId;
    selectedCameraId = DEVICE_DISABLED_DEVICE_ID;
    window.log.info(
      `openMediaDevices videoDevice:${selectedCameraId} audioDevice:${selectedAudioInputId}`
    );

    localStream = getBlackSilenceMediaStream();
    localStream.getTracks().forEach(track => {
      if (localStream) {
        peerConnection?.addTrack(track, localStream);
      }
    });
  } catch (err) {
    window.log.warn('openMediaDevices: ', err);
    ToastUtils.pushVideoCallPermissionNeeded();
    closeVideoCall();
  }
  callVideoListeners();
}

export async function USER_callRecipient(recipient: string) {
  if (!getCallMediaPermissionsSettings()) {
    ToastUtils.pushVideoCallPermissionNeeded();
    return;
  }
  // Offline, the pre-offer can't be sent, so the call popup would open only to fail. Check before
  // dispatching startingCallWith() below, which is what opens it. navigator.onLine covers the 1s
  // debounce before disconnect() flips window.isOnline.
  if (!window.isOnline || !window.navigator.onLine) {
    ToastUtils.pushToastError('checkInternetConnection', window.i18n('checkInternetConnection'));
    return;
  }
  if (currentCallUUID) {
    window.log.warn(
      'Looks like we are already in a call as in USER_callRecipient is not undefined'
    );
    return;
  }
  await updateConnectedDevices();
  const now = Date.now();
  window?.log?.info(`starting call with ${ed25519Str(recipient)}..`);
  window.inboxStore?.dispatch(
    startingCallWith({
      pubkey: recipient,
    })
  );
  if (peerConnection) {
    throw new Error('USER_callRecipient peerConnection is already initialized ');
  }
  currentCallUUID = uuidv4();
  const justCreatedCallUUID = currentCallUUID;
  peerConnection = createOrGetPeerConnection(recipient);
  // send a pre offer just to wake up the device on the remote side
  const preOfferMsg = new CallMessage({
    timestamp: now,
    type: SignalService.CallMessage.Type.PRE_OFFER,
    uuid: currentCallUUID,
  });

  window.log.info('Sending preOffer message to ', ed25519Str(recipient));
  const calledConvo = getConversationController().get(recipient);
  calledConvo.set('active_at', Date.now()); // addSingleOutgoingMessage does the commit for us on the convo
  weAreCallerOnCurrentCall = true;

  await calledConvo?.addSingleOutgoingMessage({
    sent_at: now,
    expireTimer: 0,
    callNotificationType: 'started-call',
  });
  openCallHistory();
  // initiating a call is analgous to sending a message request
  await approveConvoAndSendResponse(recipient, true);

  // we do it manually as the sendToPubkeyNonDurably rely on having a message saved to the db for MessageSentSuccess
  // which is not the case for a pre offer message (the message only exists in memory)
  const rawMessage = await MessageUtils.toRawMessage(PubKey.cast(recipient), preOfferMsg);
  const { wrappedEnvelope } = await MessageSender.send(rawMessage);
  // eslint-disable-next-line @typescript-eslint/ban-ts-comment
  // @ts-expect-error -- returning Uint8Array intentionally
  void PnServer.notifyPnServer(wrappedEnvelope, recipient);

  await openMediaDevicesAndAddTracks();
  await createOfferAndSendIt(recipient);

  // close and end the call if callTimeoutMs is reached ans still not connected
  // eslint-disable-next-line @typescript-eslint/no-misused-promises
  global.setTimeout(async () => {
    if (justCreatedCallUUID === currentCallUUID && getIsRinging()) {
      window.log.info(
        'calling timeout reached. hanging up the call we started:',
        justCreatedCallUUID
      );
      await USER_hangup(recipient);
    }
  }, callTimeoutMs);
}

const iceCandidates: Array<RTCIceCandidate> = [];
const iceSenderDebouncer = _.debounce(async (recipient: string) => {
  if (!iceCandidates) {
    return;
  }
  const validCandidates = _.compact(
    iceCandidates.map(c => {
      if (
        c.sdpMLineIndex !== null &&
        c.sdpMLineIndex !== undefined &&
        c.sdpMid !== null &&
        c.candidate
      ) {
        return {
          sdpMLineIndex: c.sdpMLineIndex,
          sdpMid: c.sdpMid,
          candidate: c.candidate,
        };
      }
      return null;
    })
  );
  if (!currentCallUUID) {
    window.log.warn('Cannot send ice candidates without a currentCallUUID');
    return;
  }
  const callIceCandicates = new CallMessage({
    timestamp: Date.now(),
    type: SignalService.CallMessage.Type.ICE_CANDIDATES,
    sdpMLineIndexes: validCandidates.map(c => c.sdpMLineIndex),
    sdpMids: validCandidates.map(c => c.sdpMid),
    sdps: validCandidates.map(c => c.candidate),
    uuid: currentCallUUID,
  });

  window.log.info(
    `sending ICE CANDIDATES MESSAGE to ${ed25519Str(recipient)} about call ${currentCallUUID}`
  );

  await getMessageQueue().sendToPubKeyNonDurably(PubKey.cast(recipient), callIceCandicates);
}, 2000);

const findLastMessageTypeFromSender = (sender: string, msgType: SignalService.CallMessage.Type) => {
  const msgCacheFromSenderWithDevices = callCache.get(sender);
  if (!msgCacheFromSenderWithDevices) {
    return undefined;
  }

  // FIXME this does not sort by timestamp as we do not have a timestamp stored in the SignalService.CallMessage object...
  const allMsg = _.flattenDeep([...msgCacheFromSenderWithDevices.values()]);
  const allMsgFromType = allMsg.filter(m => m.type === msgType);
  const lastMessageOfType = _.last(allMsgFromType);

  if (!lastMessageOfType) {
    return undefined;
  }
  return lastMessageOfType;
};

function handleSignalingStateChangeEvent() {
  if (peerConnection?.signalingState === 'closed') {
    closeVideoCall();
  }
}

function handleConnectionStateChanged(pubkey: string) {
  window.log.info('handleConnectionStateChanged :', peerConnection?.connectionState);

  if (peerConnection?.signalingState === 'closed') {
    // signalingState only ever becomes 'closed' as a result of calling RTCPeerConnection.close()
    // ourselves (there's no negotiation path or remote action that reaches it) - so seeing it here
    // means we are already the ones ending this call, not that the connection dropped and might
    // come back. Dispatching callReconnecting() was wrong: it told the UI to show
    // "Reconnecting...", but nothing is going to reconnect a connection we just closed. Match
    // handleSignalingStateChangeEvent()'s handling of this exact same condition and end the call
    // instead.
    closeVideoCall();
  } else if (peerConnection?.connectionState === 'failed') {
    // 'failed' can be reached directly (e.g. ICE never found a working candidate pair on the
    // first attempt) without ever passing through the ICE-level 'disconnected' state below, so
    // this needs to trigger the same reconnect flow, not just flip the UI to "Reconnecting...".
    startReconnectFlow(pubkey);
  } else if (peerConnection?.connectionState === 'connected') {
    clearReconnectState();

    const firstAudioInput = audioInputsList?.[0].deviceId || undefined;
    if (firstAudioInput) {
      void selectAudioInputByDeviceId(firstAudioInput);
    }

    const firstAudioOutput = audioOutputsList?.[0].deviceId || undefined;
    if (firstAudioOutput) {
      void selectAudioOutputByDeviceId(firstAudioOutput);
    }

    // Only start the timer on the first connection - a reconnect must keep the original start time,
    // otherwise the on-screen duration resets to 00:00 every time the call recovers.
    if (!currentCallStartTimestamp) {
      currentCallStartTimestamp = Date.now();
    }
    currentCallHasConnected = true;

    window.inboxStore?.dispatch(callConnected({ pubkey }));
  }
}

function closeVideoCall() {
  window.log.info('closingVideoCall ');
  clearReconnectState();
  currentCallStartTimestamp = undefined;
  currentCallHasConnected = false;
  weAreCallerOnCurrentCall = undefined;
  if (peerConnection) {
    peerConnection.ontrack = null;
    peerConnection.onicecandidate = null;
    peerConnection.oniceconnectionstatechange = null;
    peerConnection.onconnectionstatechange = null;
    peerConnection.onsignalingstatechange = null;
    peerConnection.onicegatheringstatechange = null;
    peerConnection.onnegotiationneeded = null;

    if (dataChannel) {
      dataChannel.close();
      dataChannel = null;
    }
    if (localStream) {
      localStream.getTracks().forEach(track => {
        track.stop();
        localStream?.removeTrack(track);
      });
    }

    if (remoteStream) {
      remoteStream.getTracks().forEach(track => {
        track.stop();
        remoteStream?.removeTrack(track);
      });
    }

    peerConnection.close();
    peerConnection = null;
  }

  localStream = null;
  remoteStream = null;
  selectedCameraId = DEVICE_DISABLED_DEVICE_ID;
  selectedAudioInputId = DEVICE_DISABLED_DEVICE_ID;
  currentCallUUID = undefined;

  window.inboxStore?.dispatch(setFullScreenCall(false));
  window.inboxStore?.dispatch(endCall());

  remoteVideoStreamIsMuted = true;
  remoteAudioIsMuted = false;

  makingOffer = false;
  ignoreOffer = false;
  isSettingRemoteAnswerPending = false;
  lastOutgoingOfferTimestamp = -Infinity;
  callVideoListeners();
}

function getCallingStateOutsideOfRedux() {
  const ongoingCallWith = window.inboxStore?.getState().call.ongoingWith as string | undefined;
  const ongoingCallStatus = window.inboxStore?.getState().call.ongoingCallStatus as CallStatusEnum;
  return { ongoingCallWith, ongoingCallStatus };
}

function onDataChannelReceivedMessage(ev: MessageEvent<string>) {
  try {
    const parsed = JSON.parse(ev.data);

    if (parsed.hangup !== undefined) {
      const { ongoingCallStatus, ongoingCallWith } = getCallingStateOutsideOfRedux();
      if (
        (ongoingCallStatus === 'connecting' ||
          ongoingCallStatus === 'offering' ||
          ongoingCallStatus === 'ongoing') &&
        ongoingCallWith
      ) {
        void handleCallTypeEndCall(ongoingCallWith, currentCallUUID);
      }

      return;
    }

    if (parsed.video !== undefined) {
      remoteVideoStreamIsMuted = !parsed.video;
    }
    if (parsed.audio !== undefined) {
      remoteAudioIsMuted = !parsed.audio;
    }
  } catch (e) {
    window.log.warn('onDataChannelReceivedMessage Could not parse data in event', ev);
  }
  callVideoListeners();
}
function onDataChannelOnOpen() {
  window.log.info('onDataChannelOnOpen: sending video status');
  sendVideoStatusViaDataChannel();
}

function clearReconnectState() {
  if (reconnectRetryTimer) {
    global.clearTimeout(reconnectRetryTimer);
    reconnectRetryTimer = null;
  }
  if (reconnectGiveUpTimer) {
    global.clearTimeout(reconnectGiveUpTimer);
    reconnectGiveUpTimer = null;
  }
  reconnectAttemptCount = 0;
  reconnectDeadlineAt = undefined;
  reconnectInProgress = false;
}

function scheduleReconnectGiveUp(withPubkey: string) {
  const callUUIDAtScheduleTime = currentCallUUID;
  if (reconnectGiveUpTimer) {
    global.clearTimeout(reconnectGiveUpTimer);
  }
  // Always target the one shared reconnectDeadlineAt, not a fresh RECONNECT_TIME_LIMIT_MS from
  // whenever this happens to run - see the reconnectDeadlineAt comment above for why that
  // matters. Guard against it somehow being called after the deadline (or without one set) by
  // firing on the next tick rather than passing a negative delay.
  const remainingMs = Math.max((reconnectDeadlineAt ?? Date.now()) - Date.now(), 0);
  // eslint-disable-next-line @typescript-eslint/no-misused-promises
  reconnectGiveUpTimer = global.setTimeout(async () => {
    reconnectGiveUpTimer = null;
    if (!reconnectInProgress || currentCallUUID !== callUUIDAtScheduleTime) {
      return; // call ended, or a different call started, since this was scheduled
    }
    if (peerConnection?.connectionState === 'connected') {
      clearReconnectState();
      return;
    }
    window.log.warn(
      `scheduleReconnectGiveUp: call ${callUUIDAtScheduleTime} did not recover in time; hanging up automatically`
    );
    clearReconnectState();
    await USER_hangup(withPubkey);
  }, remainingMs);
}

function scheduleNextCallerAttempt(withPubkey: string) {
  const callUUIDAtScheduleTime = currentCallUUID;
  // Don't bother scheduling an attempt that would only fire at or after the shared deadline -
  // scheduleReconnectGiveUp() already owns hanging up at that point, so there's nothing for this
  // attempt to usefully do; the callee may well have already hung up and sent END_CALL by then.
  const remainingMs = (reconnectDeadlineAt ?? 0) - Date.now();
  if (remainingMs <= RECONNECT_INTERVAL_MS) {
    return;
  }
  // eslint-disable-next-line @typescript-eslint/no-misused-promises
  reconnectRetryTimer = global.setTimeout(async () => {
    reconnectRetryTimer = null;
    if (!reconnectInProgress || currentCallUUID !== callUUIDAtScheduleTime) {
      return; // call ended or already recovered
    }
    if (peerConnection?.connectionState === 'connected') {
      clearReconnectState();
      return;
    }
    await attemptCallerReconnect(withPubkey);
  }, RECONNECT_INTERVAL_MS);
}

async function attemptCallerReconnect(withPubkey: string) {
  const callUUIDAtAttemptStart = currentCallUUID;

  // Belt-and-suspenders check against the same shared deadline scheduleNextCallerAttempt already
  // checked before arming this timer: if enough real time has passed since then (e.g. the previous
  // attempt's own network round trip ran long), skip this attempt rather than sending an offer the
  // other side has likely already given up waiting for.
  if (reconnectDeadlineAt !== undefined && Date.now() >= reconnectDeadlineAt) {
    return;
  }

  reconnectAttemptCount += 1;
  const remainingMs = (reconnectDeadlineAt ?? 0) - Date.now();
  window.log.info(
    `attemptCallerReconnect: attempt ${reconnectAttemptCount} for call ${callUUIDAtAttemptStart}, ${remainingMs}ms left before shared give-up deadline`
  );

  if (peerConnection) {
    // ICE restart on the existing connection, then re-signal a fresh offer over the message
    // layer so the other side actually gets it - restartIce() alone only helps if the local
    // ICE agent can still reach the peer at all.
    (peerConnection as any).restartIce();
  }
  // Send with a single attempt (instead of MessageSender's default of 7) here. Each attempt is
  // RECONNECT_INTERVAL_MS apart and all bounded by the shared reconnectDeadlineAt (see
  // startReconnectFlow()) - letting a single attempt retry internally up to 7 times (each try can
  // itself take up to ~100s, e.g. over onion routing) could by itself burn through the entire
  // give-up budget, so the outer loop never even gets a second try. A quick failure here just
  // means the next scheduled attempt (or the callee answering once an offer does land) tries
  // again instead.
  await createOfferAndSendIt(withPubkey, 1);

  if (!reconnectInProgress || currentCallUUID !== callUUIDAtAttemptStart) {
    return; // call ended, or already recovered/replaced, while we were sending the offer
  }

  // scheduleNextCallerAttempt() itself checks the shared deadline before arming another timer -
  // there's no separate attempt-count limit here anymore, on purpose (see the RECONNECT_* comment
  // above): the one shared deadline is what decides when the caller stops trying, same as it's
  // what decides when either side hangs up.
  scheduleNextCallerAttempt(withPubkey);
}

/**
 * Called when an established call's connection drops (ICE state 'disconnected'/'failed', or the
 * aggregate connectionState 'failed'). Mirrors bchat-android's onIceConnectionChange +
 * networkReestablished(): the caller actively retries (ICE restart + a freshly signaled offer),
 * every RECONNECT_INTERVAL_MS until the shared deadline, while the callee just waits for that new offer
 * to arrive - it already answers any mid-call offer automatically (see "Got a new offer message
 * from our ongoing call" in handleCallTypeOffer below). Either side gives up and hangs up
 * automatically if the call never recovers, instead of leaving it stuck showing
 * "Reconnecting..." forever with nothing actually happening.
 *
 * This is specifically for a call that WAS connected and then dropped - not for the initial
 * connection attempt, which can hit these same connectionState/iceConnectionState values (e.g.
 * ICE never finding a working pair on the very first try) while still just setting up. That
 * initial phase already has its own give-up behaviour (callTimeoutMs, 60s, in USER_callRecipient)
 * and its own "still ringing/connecting" UI. currentCallHasConnected is only ever set once the
 * connection actually reaches 'connected' for the first time (see handleConnectionStateChanged
 * below) and cleared on hangup, so it's a direct signal for "has this call ever connected" -
 * without checking it here, an initial-connection failure would incorrectly show "Reconnecting..."
 * and, for the callee, hang up after RECONNECT_TIME_LIMIT_MS (30s) instead of the normal 60s.
 */
function startReconnectFlow(withPubkey: string) {
  if (reconnectInProgress || !currentCallUUID || !currentCallHasConnected) {
    return;
  }
  reconnectInProgress = true;
  // Set the one shared deadline this whole flow is measured against, on both sides - see the
  // reconnectDeadlineAt comment above. Both this call's watchdog and the caller's attempt loop
  // read it back rather than each counting down their own RECONNECT_TIME_LIMIT_MS.
  reconnectDeadlineAt = Date.now() + RECONNECT_TIME_LIMIT_MS;
  window.inboxStore?.dispatch(callReconnecting({ pubkey: withPubkey }));

  // Start the overall give-up watchdog immediately, for both roles, instead of only scheduling
  // it once the caller's attempt count is exhausted. The caller's own attempts are not
  // guaranteed to run their full course within RECONNECT_TIME_LIMIT_MS - each one sends an offer
  // that can itself take a while - so gating this behind "no retries left" meant a slow attempt
  // could keep the call stuck showing "Reconnecting..." far longer than the 30s this watchdog is
  // meant to cap things at. Starting it here means the call auto-hangs-up at the shared deadline
  // no matter how far the attempt loop below has gotten.
  scheduleReconnectGiveUp(withPubkey);

  if (weAreCallerOnCurrentCall === true) {
    // Don't act on the very first sign of trouble instantly - a lot of "disconnected"/"failed"
    // blips (a brief wifi hiccup, a network handover) clear up on their own within a second or
    // two without any help. Wait one interval before the first real attempt (ICE restart + a
    // re-signaled offer), same cadence bchat-android uses before its first reconnect check.
    scheduleNextCallerAttempt(withPubkey);
  }
  // We're the callee: there's nothing for us to actively send - we'll automatically answer the
  // new offer once the caller's retry reaches us. The give-up watchdog scheduled above already
  // guards against the call hanging forever if that offer never arrives at all.
}

function createOrGetPeerConnection(withPubkey: string) {
  if (peerConnection) {
    return peerConnection;
  }
  remoteStream = new MediaStream();
  const sampleOfICeServers = _.sampleSize(iceServersFullArray, 2);
  peerConnection = new RTCPeerConnection({ ...configuration, iceServers: sampleOfICeServers });
  dataChannel = peerConnection.createDataChannel('bchat-datachannel', {
    ordered: true,
    negotiated: true,
    id: 548, // fixed channel id shared with the other BChat apps - must not change
  });

  dataChannel.onmessage = onDataChannelReceivedMessage;
  dataChannel.onopen = onDataChannelOnOpen;
  peerConnection.onsignalingstatechange = handleSignalingStateChangeEvent;
  peerConnection.ontrack = event => {
    event.track.onunmute = () => {
      remoteStream?.addTrack(event.track);
      callVideoListeners();
    };
    event.track.onmute = () => {
      remoteStream?.removeTrack(event.track);
      callVideoListeners();
    };
  };
  peerConnection.onconnectionstatechange = () => {
    handleConnectionStateChanged(withPubkey);
  };

  peerConnection.onicecandidate = event => {
    handleIceCandidates(event, withPubkey);
  };

  peerConnection.oniceconnectionstatechange = () => {
    window.log.info(
      'oniceconnectionstatechange peerConnection.iceConnectionState: ',
      peerConnection?.iceConnectionState
    );

    if (
      peerConnection &&
      (peerConnection.iceConnectionState === 'disconnected' ||
        peerConnection.iceConnectionState === 'failed') &&
      withPubkey?.length
    ) {
      startReconnectFlow(withPubkey);
    } else if (
      peerConnection?.iceConnectionState === 'connected' ||
      peerConnection?.iceConnectionState === 'completed'
    ) {
      clearReconnectState();
    }
  };

  return peerConnection;
}

export async function USER_acceptIncomingCallRequest(fromSender: string) {
  window.log.info('USER_acceptIncomingCallRequest');
  if (currentCallUUID) {
    window.log.warn(
      'Looks like we are already in a call as in USER_acceptIncomingCallRequest is not undefined'
    );
    return;
  }
  await updateConnectedDevices();

  const lastOfferMessage = findLastMessageTypeFromSender(
    fromSender,
    SignalService.CallMessage.Type.OFFER
  );

  if (!lastOfferMessage) {
    window?.log?.info(
      'incoming call request cannot be accepted as the corresponding message is not found'
    );
    return;
  }
  if (!lastOfferMessage.uuid) {
    window?.log?.info('incoming call request cannot be accepted as uuid is invalid');
    return;
  }
  window.inboxStore?.dispatch(answerCall({ pubkey: fromSender }));
  await openConversationWithMessages({ conversationKey: fromSender, messageId: null });
  if (peerConnection) {
    throw new Error('USER_acceptIncomingCallRequest: peerConnection is already set.');
  }
  currentCallUUID = lastOfferMessage.uuid;

  peerConnection = createOrGetPeerConnection(fromSender);

  await openMediaDevicesAndAddTracks();

  const { sdps } = lastOfferMessage;
  if (!sdps || sdps.length === 0) {
    window?.log?.info(
      'incoming call request cannot be accepted as the corresponding sdps is empty'
    );
    return;
  }
  try {
    await peerConnection.setRemoteDescription(
      new RTCSessionDescription({ sdp: sdps[0], type: 'offer' })
    );
  } catch (e) {
    window.log?.error(`Error setting RTC BChat Description ${e}`);
  }

  const lastCandidatesFromSender = findLastMessageTypeFromSender(
    fromSender,
    SignalService.CallMessage.Type.ICE_CANDIDATES
  );

  if (lastCandidatesFromSender) {
    window.log.info('found sender ice candicate message already sent. Using it');
    for (let index = 0; index < lastCandidatesFromSender.sdps.length; index++) {
      const sdp = lastCandidatesFromSender.sdps[index];
      const sdpMLineIndex = lastCandidatesFromSender.sdpMLineIndexes[index];
      const sdpMid = lastCandidatesFromSender.sdpMids[index];
      const candicate = new RTCIceCandidate({ sdpMid, sdpMLineIndex, candidate: sdp });
      // eslint-disable-next-line no-await-in-loop
      await peerConnection.addIceCandidate(candicate);
    }
  }
  const networkTimestamp = getNowWithNetworkOffset();
  const callerConvo = getConversationController().get(fromSender);
  callerConvo.set('active_at', networkTimestamp);
  await callerConvo?.addSingleIncomingMessage({
    source: UserUtils.getOurPubKeyStrFromCache(),
    sent_at: networkTimestamp,
    received_at: networkTimestamp,
    expireTimer: 0,
    callNotificationType: 'answered-a-call',
    unread: 0,
  });
  openCallHistory();
  await buildAnswerAndSendIt(fromSender);

  // consider the conversation completely approved
  await callerConvo.setDidApproveMe(true);
  await approveConvoAndSendResponse(fromSender, true);
}

export async function rejectCallAlreadyAnotherCall(fromSender: string, forcedUUID: string) {
  window.log.info(`rejectCallAlreadyAnotherCall ${ed25519Str(fromSender)}: ${forcedUUID}`);
  rejectedCallUUIDS.add(forcedUUID);
  const rejectCallMessage = new CallMessage({
    type: SignalService.CallMessage.Type.END_CALL,
    timestamp: Date.now(),
    uuid: forcedUUID,
  });
  await sendCallMessageAndSync(rejectCallMessage, fromSender);

  // delete all msg not from that uuid only but from that sender pubkey
  clearCallCacheFromPubkeyAndUUID(fromSender, forcedUUID);
}

export async function USER_rejectIncomingCallRequest(fromSender: string) {
  // close the popup call
  window.inboxStore?.dispatch(endCall());
  const lastOfferMessage = findLastMessageTypeFromSender(
    fromSender,
    SignalService.CallMessage.Type.OFFER
  );

  const aboutCallUUID = lastOfferMessage?.uuid;
  window.log.info(`USER_rejectIncomingCallRequest ${ed25519Str(fromSender)}: ${aboutCallUUID}`);
  if (aboutCallUUID) {
    rejectedCallUUIDS.add(aboutCallUUID);
    const endCallMessage = new CallMessage({
      type: SignalService.CallMessage.Type.END_CALL,
      timestamp: Date.now(),
      uuid: aboutCallUUID,
    });
    // sync the reject event so our other devices remove the popup too
    await sendCallMessageAndSync(endCallMessage, fromSender);
    // delete all msg not from that uuid only but from that sender pubkey
    clearCallCacheFromPubkeyAndUUID(fromSender, aboutCallUUID);
  }
  const { ongoingCallStatus, ongoingCallWith } = getCallingStateOutsideOfRedux();

  // clear the ongoing call if needed
  if (ongoingCallWith && ongoingCallStatus && ongoingCallWith === fromSender) {
    closeVideoCall();
  }
  await addMissedCallMessage(fromSender, Date.now());
}

async function sendCallMessageAndSync(callmessage: CallMessage, user: string) {
  await Promise.all([
    getMessageQueue().sendToPubKeyNonDurably(PubKey.cast(user), callmessage),
    getMessageQueue().sendToPubKeyNonDurably(UserUtils.getOurPubKeyFromCache(), callmessage),
  ]);
}

export async function USER_hangup(fromSender: string) {
  window.log.info('USER_hangup');

  if (!currentCallUUID) {
    window.log.warn('should not be able to hangup without a currentCallUUID');
    return;
  } else {
    rejectedCallUUIDS.add(currentCallUUID);
    const endCallMessage = new CallMessage({
      type: SignalService.CallMessage.Type.END_CALL,
      timestamp: Date.now(),
      uuid: currentCallUUID,
    });
    void getMessageQueue().sendToPubKeyNonDurably(PubKey.cast(fromSender), endCallMessage);
  }

  window.inboxStore?.dispatch(endCall());
  window.log.info('sending hangup with an END_CALL MESSAGE');

  sendHangupViaDataChannel();

  clearCallCacheFromPubkeyAndUUID(fromSender, currentCallUUID);

  closeVideoCall();
}

/**
 * This can actually be called from either the datachannel or from the receiver END_CALL event
 */
export async function handleCallTypeEndCall(sender: string, aboutCallUUID?: string) {
  window.log.info('handling callMessage END_CALL:', aboutCallUUID);

  if (aboutCallUUID) {
    rejectedCallUUIDS.add(aboutCallUUID);
    const { ongoingCallStatus, ongoingCallWith } = getCallingStateOutsideOfRedux();
    // when the offer came in, for the missed call message (read before the cache is cleared)
    const offerTimestamp = callCache
      .get(sender)
      ?.get(aboutCallUUID)
      ?.find(cached => cached.type === SignalService.CallMessage.Type.OFFER)?.timestamp;

    clearCallCacheFromPubkeyAndUUID(sender, aboutCallUUID);

    // this is a end call from ourself. We must remove the popup about the incoming call
    // if it matches the owner of this callUUID
    if (sender === UserUtils.getOurPubKeyStrFromCache()) {
      const ownerOfCall = getOwnerOfCallUUID(aboutCallUUID);

      if (
        (ongoingCallStatus === 'incoming' || ongoingCallStatus === 'connecting') &&
        ongoingCallWith === ownerOfCall
      ) {
        closeVideoCall();
        window.inboxStore?.dispatch(endCall());
      }
      return;
    }

    // remote user hangup while we were on the call with him
    if (aboutCallUUID === currentCallUUID) {
      closeVideoCall();
      window.inboxStore?.dispatch(endCall());
    } else if (
      ongoingCallWith === sender &&
      (ongoingCallStatus === 'incoming' || ongoingCallStatus === 'connecting')
    ) {
      // remote user hangup an offer he sent but we did not accept it yet
      window.inboxStore?.dispatch(endCall());
      // the call rang and was neither accepted nor rejected (the caller hung up, or gave up after
      // callTimeoutMs): a missed call, as when we reject it ourselves
      if (ongoingCallStatus === 'incoming') {
        await addMissedCallMessage(sender, offerTimestamp || Date.now());
      }
    }
  }
}

async function buildAnswerAndSendIt(sender: string) {
  if (peerConnection) {
    if (!currentCallUUID) {
      window.log.warn('cannot send answer without a currentCallUUID');
      return;
    }
    await (peerConnection as any).setLocalDescription();
    const answer = peerConnection.localDescription;
    if (!answer?.sdp || answer.sdp.length === 0) {
      window.log.warn('failed to create answer');
      return;
    }
    const answerSdp = answer.sdp;
    const callAnswerMessage = new CallMessage({
      timestamp: Date.now(),
      type: SignalService.CallMessage.Type.ANSWER,
      sdps: [answerSdp],
      uuid: currentCallUUID,
    });

    window.log.info('sending ANSWER MESSAGE and sync');
    await sendCallMessageAndSync(callAnswerMessage, sender);
  }
}

export function isCallRejected(uuid: string) {
  return rejectedCallUUIDS.has(uuid);
}

function getCachedMessageFromCallMessage(
  callMessage: SignalService.CallMessage,
  envelopeTimestamp: number
) {
  return {
    type: callMessage.type,
    sdps: callMessage.sdps,
    sdpMLineIndexes: callMessage.sdpMLineIndexes,
    sdpMids: callMessage.sdpMids,
    uuid: callMessage.uuid,
    timestamp: envelopeTimestamp,
  };
}

async function isUserApprovedOrWeSentAMessage(user: string) {
  const isApproved = getConversationController()
    .get(user)
    ?.isApproved();

  if (isApproved) {
    return true;
  }

  return hasConversationOutgoingMessage(user);
}

export async function handleCallTypeOffer(
  sender: string,
  callMessage: SignalService.CallMessage,
  incomingOfferTimestamp: number
) {
  try {
    const remoteCallUUID = callMessage.uuid;
    if (!remoteCallUUID || remoteCallUUID.length === 0) {
      throw new Error('incoming offer call has no valid uuid');
    }
    window.log.info('handling callMessage OFFER with uuid: ', remoteCallUUID);

    if (!getCallMediaPermissionsSettings()) {
      const cachedMsg = getCachedMessageFromCallMessage(callMessage, incomingOfferTimestamp);
      pushCallMessageToCallCache(sender, remoteCallUUID, cachedMsg);
      await handleMissedCall(sender, incomingOfferTimestamp, 'permissions');
      return;
    }

    const shouldDisplayOffer = await isUserApprovedOrWeSentAMessage(sender);
    if (!shouldDisplayOffer) {
      const cachedMsg = getCachedMessageFromCallMessage(callMessage, incomingOfferTimestamp);
      pushCallMessageToCallCache(sender, remoteCallUUID, cachedMsg);

      await handleMissedCall(sender, incomingOfferTimestamp, 'not-approved');
      return;
    }

    if (currentCallUUID && currentCallUUID !== remoteCallUUID) {
      // we just got a new offer with a different callUUID. this is a missed call (from either the same sender or another one)
      if (callCache.get(sender)?.has(currentCallUUID)) {
        // this is a missed call from the same sender but with a different callID.
        // another call from another device maybe? just reject it.
        await rejectCallAlreadyAnotherCall(sender, remoteCallUUID);
        return;
      }
      // add a message in the convo with this user about the missed call.
      await handleMissedCall(sender, incomingOfferTimestamp, 'another-call-ongoing');
      // Here, we are in a call, and we got an offer from someone we are in a call with, and not one of his other devices.
      // Just hangup automatically the call on the calling side.

      await rejectCallAlreadyAnotherCall(sender, remoteCallUUID);

      return;
    }

    const readyForOffer =
      !makingOffer && (peerConnection?.signalingState === 'stable' || isSettingRemoteAnswerPending);
    const polite = lastOutgoingOfferTimestamp < incomingOfferTimestamp;
    const offerCollision = !readyForOffer;
    ignoreOffer = !polite && offerCollision;

    if (ignoreOffer) {
      window.log?.warn('Received offer when unready for offer; Ignoring offer.');
      return;
    }

    if (peerConnection && remoteCallUUID === currentCallUUID && currentCallUUID) {
      window.log.info('Got a new offer message from our ongoing call');

      const remoteOfferDesc = new RTCSessionDescription({
        type: 'offer',
        sdp: callMessage.sdps[0],
      });
      isSettingRemoteAnswerPending = false;

      await peerConnection.setRemoteDescription(remoteOfferDesc); // SRD rolls back as needed
      isSettingRemoteAnswerPending = false;

      await buildAnswerAndSendIt(sender);
    } else {
      window.inboxStore?.dispatch(incomingCall({ pubkey: sender }));

      // show a notification
      const callerConvo = getConversationController().get(sender);
      const convNotif = callerConvo?.getEffectiveNotificationSetting() || 'disabled';
      if (convNotif === 'disabled') {
        window?.log?.info('notifications disabled for convo', ed25519Str(sender));
      } else if (callerConvo) {
        await callerConvo.notifyIncomingCall();
      }
    }
    const cachedMessage = getCachedMessageFromCallMessage(callMessage, incomingOfferTimestamp);

    pushCallMessageToCallCache(sender, remoteCallUUID, cachedMessage);
  } catch (err) {
    window.log?.error(`Error handling offer message ${err}`);
  }
}

export async function handleMissedCall(
  sender: string,
  incomingOfferTimestamp: number,
  reason: 'not-approved' | 'permissions' | 'another-call-ongoing'
) {
  const incomingCallConversation = getConversationController().get(sender);

  const displayname =
    incomingCallConversation?.getNickname() ||
    incomingCallConversation?.getProfileName() ||
    'Unknown';

  const openPrivacySettings = () => {
    window.inboxStore?.dispatch(showLeftPaneSection(SectionType.Settings));
    window.inboxStore?.dispatch(showSettingsSection(BchatSettingCategory.Privacy));
  };
  const momentTimestamp = moment(incomingOfferTimestamp);
  const currentDate = moment();
  // Calculate one minute ago from the current date
  const oneMinuteAgo = currentDate.subtract(1, 'minutes');
  const timeValidation = momentTimestamp?.isSameOrAfter(oneMinuteAgo);

  switch (reason) {
    case 'permissions':
      timeValidation &&
        window.inboxStore?.dispatch(
          updateConfirmModal({
            title: window.i18n('callMissedTitle'),
            message: missedCallPermissionHtml(displayname),
            okTheme: BchatButtonColor.Primary,
            onClickOk: async () => {
              openPrivacySettings();
            },
            onClickCancel: async () => {
              window.inboxStore?.dispatch(updateConfirmModal(null));
            },
            iconShow: true,
            customIcon: createElement(MissedCallIcon, { iconSize: 27 }),
          })
        );
      // the Call Missed popup above already says this - no toast with the same text as well
      break;
    case 'another-call-ongoing':
      ToastUtils.pushedMissedCall(displayname);
      break;
    case 'not-approved':
      ToastUtils.pushedMissedCallNotApproved(displayname);
      break;
    default:
  }

  await addMissedCallMessage(sender, incomingOfferTimestamp);
}

async function addMissedCallMessage(callerPubkey: string, sentAt: number) {
  const incomingCallConversation = getConversationController().get(callerPubkey);

  if (incomingCallConversation.isActive()) {
    incomingCallConversation.set('active_at', getNowWithNetworkOffset());
  }

  await incomingCallConversation?.addSingleIncomingMessage({
    source: callerPubkey,
    sent_at: sentAt,
    received_at: getNowWithNetworkOffset(),
    expireTimer: 0,
    callNotificationType: 'missed-call',
    unread: 1,
  });
  openCallHistory();
}

function getOwnerOfCallUUID(callUUID: string) {
  for (const deviceKey of callCache.keys()) {
    for (const callUUIDEntry of callCache.get(deviceKey) as Map<
      string,
      Array<CachedCallMessageType>
    >) {
      if (callUUIDEntry[0] === callUUID) {
        return deviceKey;
      }
    }
  }
  return null;
}

export async function handleCallTypeAnswer(
  sender: string,
  callMessage: SignalService.CallMessage,
  envelopeTimestamp: number
) {
  if (!callMessage.sdps || callMessage.sdps.length === 0) {
    window.log.warn('cannot handle answered message without signal description proto sdps');
    return;
  }
  const callMessageUUID = callMessage.uuid;
  if (!callMessageUUID || callMessageUUID.length === 0) {
    window.log.warn('handleCallTypeAnswer has no valid uuid');
    return;
  }

  // this is an answer we sent to ourself, this must be about another of our device accepting an incoming call.
  // if we accepted that call already from the current device, currentCallUUID would be set
  if (sender === UserUtils.getOurPubKeyStrFromCache()) {
    // when we answer a call, we get this message on all our devices, including the one we just accepted the call with.

    const isDeviceWhichJustAcceptedCall = currentCallUUID === callMessageUUID;

    if (isDeviceWhichJustAcceptedCall) {
      window.log.info(
        `isDeviceWhichJustAcceptedCall: skipping message back ANSWER from ourself about call ${callMessageUUID}`
      );

      return;
    }
    window.log.info(`handling callMessage ANSWER from ourself about call ${callMessageUUID}`);

    const { ongoingCallStatus, ongoingCallWith } = getCallingStateOutsideOfRedux();
    const foundOwnerOfCallUUID = getOwnerOfCallUUID(callMessageUUID);

    if (callMessageUUID !== currentCallUUID) {
      // this is an answer we sent from another of our devices
      // automatically close that call
      if (foundOwnerOfCallUUID) {
        rejectedCallUUIDS.add(callMessageUUID);
        // if this call is about the one being currently displayed, force close it
        if (ongoingCallStatus && ongoingCallWith === foundOwnerOfCallUUID) {
          closeVideoCall();
        }

        window.inboxStore?.dispatch(endCall());
      }
    }
    return;
  }
  window.log.info(`handling callMessage ANSWER from ${callMessageUUID}`);

  const cachedMessage = getCachedMessageFromCallMessage(callMessage, envelopeTimestamp);

  pushCallMessageToCallCache(sender, callMessageUUID, cachedMessage);

  if (!peerConnection) {
    window.log.info('handleCallTypeAnswer without peer connection. Dropping');
    return;
  }
  window.inboxStore?.dispatch(
    answerCall({
      pubkey: sender,
    })
  );

  try {
    isSettingRemoteAnswerPending = true;

    const remoteDesc = new RTCSessionDescription({
      type: 'answer',
      sdp: callMessage.sdps[0],
    });

    await peerConnection?.setRemoteDescription(remoteDesc); // SRD rolls back as needed
  } catch (e) {
    window.log.warn('setRemoteDescriptio failed:', e);
  } finally {
    isSettingRemoteAnswerPending = false;
  }
}

export async function handleCallTypeIceCandidates(
  sender: string,
  callMessage: SignalService.CallMessage,
  envelopeTimestamp: number
) {
  if (!callMessage.sdps || callMessage.sdps.length === 0) {
    window.log.warn('cannot handle iceCandicates message without candidates');
    return;
  }
  const remoteCallUUID = callMessage.uuid;
  if (!remoteCallUUID || remoteCallUUID.length === 0) {
    window.log.warn('handleCallTypeIceCandidates has no valid uuid');
    return;
  }
  window.log.info('handling callMessage ICE_CANDIDATES');
  const cachedMessage = getCachedMessageFromCallMessage(callMessage, envelopeTimestamp);

  pushCallMessageToCallCache(sender, remoteCallUUID, cachedMessage);
  if (currentCallUUID && callMessage.uuid === currentCallUUID) {
    await addIceCandidateToExistingPeerConnection(callMessage);
  }
}

async function addIceCandidateToExistingPeerConnection(callMessage: SignalService.CallMessage) {
  if (peerConnection) {
    for (let index = 0; index < callMessage.sdps.length; index++) {
      const sdp = callMessage.sdps[index];
      const sdpMLineIndex = callMessage.sdpMLineIndexes[index];
      const sdpMid = callMessage.sdpMids[index];
      const candicate = new RTCIceCandidate({ sdpMid, sdpMLineIndex, candidate: sdp });
      try {
        // eslint-disable-next-line no-await-in-loop
        await peerConnection.addIceCandidate(candicate);
      } catch (err) {
        if (!ignoreOffer) {
          window.log?.warn('Error handling ICE candidates message', err);
        }
      }
    }
  } else {
    window.log.info('handleIceCandidatesMessage but we do not have a peerconnection set');
  }
}

export async function handleOtherCallTypes(
  sender: string,
  callMessage: SignalService.CallMessage,
  envelopeTimestamp: number
) {
  const remoteCallUUID = callMessage.uuid;
  if (!remoteCallUUID || remoteCallUUID.length === 0) {
    window.log.warn('handleOtherCallTypes has no valid uuid');
    return;
  }
  const cachedMessage = getCachedMessageFromCallMessage(callMessage, envelopeTimestamp);
  pushCallMessageToCallCache(sender, remoteCallUUID, cachedMessage);
}

function clearCallCacheFromPubkeyAndUUID(sender: string, callUUID: string) {
  callCache.get(sender)?.delete(callUUID);
}

function createCallCacheForPubkeyAndUUID(sender: string, uuid: string) {
  if (!callCache.has(sender)) {
    callCache.set(sender, new Map());
  }

  if (!callCache.get(sender)?.has(uuid)) {
    callCache.get(sender)?.set(uuid, []);
  }
}

function pushCallMessageToCallCache(
  sender: string,
  uuid: string,
  callMessage: CachedCallMessageType
) {
  createCallCacheForPubkeyAndUUID(sender, uuid);
  callCache
    .get(sender)
    ?.get(uuid)
    ?.push(callMessage);
}

/**
 * Called when the settings of call media permissions is set to true from the settings page.
 * Check for any recent offer and display it to the user if needed.
 */
export function onTurnedOnCallMediaPermissions() {
  // this is not ideal as this might take the not latest sender from callCache
  callCache.forEach((sender, key) => {
    sender.forEach(msgs => {
      for (const msg of msgs.reverse()) {
        if (
          msg.type === SignalService.CallMessage.Type.OFFER &&
          Date.now() - msg.timestamp < DURATION.MINUTES * 1
        ) {
          window.inboxStore?.dispatch(incomingCall({ pubkey: key }));
          break;
        }
      }
    });
  });
}

export function getCurrentCallDuration() {
  return currentCallStartTimestamp
    ? Math.floor((Date.now() - currentCallStartTimestamp) / 1000)
    : undefined;
}
