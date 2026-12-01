import  { useCallback, useState } from 'react';
import { useDispatch } from 'react-redux';
import useKey from 'react-use/lib/useKey';
import { ed25519Str } from '../../bchat/onions/onionPath';
import { forceNetworkDeletion } from '../../bchat/apis/snode_api/SNodeAPI';
import { forceSyncConfigurationNowIfNeeded } from '../../bchat/utils/syncUtils';
import { updateConfirmModal, updateDeleteAccountModal } from '../../state/ducks/modalDialog';
import { BchatButtonColor } from '../basic/BchatButton';
// import { BchatSpinner } from '../basic/BchatSpinner';

import * as Data from '../../data/data';
import { deleteAllLogs } from '../../node/logs';
import { clearFailedSendRegistry } from '../../bchat/sending/FailedSendRetry';
import { ConfirmCard } from './ConfirmCard';


export const deleteDbLocally = async (deleteType?: string) => {
  window?.log?.info('last message sent successfully. Deleting everything');
  await window.persistStore?.purge();
  window?.log?.info('store purged');

  // These message ids are about to be meaningless - the messages they point to are being
  // deleted below - and this app is about to relaunch anyway, but there's a window between
  // now and that relaunch where the periodic retry sweep in FailedSendRetry.ts could still
  // fire and try to look one of them up.
  clearFailedSendRegistry();

  await deleteAllLogs();
  window?.log?.info('deleteAllLogs: done');

    if (deleteType === 'oldVersion') {
    await Data.removeAllWithOutRecipient();
    window?.log?.info('Data.removeAllWithOutRecipient: done');
  } else {
    await Data.removeAll();
 window?.log?.info('Data.removeAll: done');
   }
  // await Data.removeAll();
  await Data.close();
  window?.log?.info('Data.close: done');
  await Data.removeDB();
  window?.log?.info('Data.removeDB: done');

  await Data.removeOtherData();
  window?.log?.info('Data.removeOtherData: done');

  window.localStorage.setItem('restart-reason', 'delete-account');
};
export async function sendConfigMessageAndDeleteEverything(deleteType?: string) {
  try {
    // DELETE LOCAL DATA ONLY, NOTHING ON NETWORK
    window?.log?.info('DeleteAccount => Sending a last SyncConfiguration');

    // be sure to wait for the message being effectively sent. Otherwise we won't be able to encrypt it for our devices !
    await forceSyncConfigurationNowIfNeeded(true);
    window?.log?.info('Last configuration message sent!');
    await deleteDbLocally(deleteType);
    window.restart();
  } catch (error) {
    // if an error happened, it's not related to the delete everything on network logic as this is handled above.
    // this could be a last sync configuration message not being sent.
    // in all case, we delete everything, and restart
    window?.log?.error(
      'Something went wrong deleting all data:',
      error && error.stack ? error.stack : error
    );
    try {
      await deleteDbLocally(deleteType);
    } catch (e) {
      window?.log?.error(e);
    } finally {
      window.restart();
    }
  }
}

async function deleteEverythingAndNetworkData() {
  try {
    // DELETE EVERYTHING ON NETWORK, AND THEN STUFF LOCALLY STORED
    // a bit of duplicate code below, but it's easier to follow every case like that (helped with returns)

    // send deletion message to the network
    const potentiallyMaliciousSnodes = await forceNetworkDeletion();
    if (potentiallyMaliciousSnodes === null) {
      window?.log?.warn('DeleteAccount => forceNetworkDeletion failed');

      // close this dialog
      window.inboxStore?.dispatch(updateDeleteAccountModal(null));
      window.inboxStore?.dispatch(
        updateConfirmModal({
          title: window.i18n('dialogClearAllDataDeletionFailedTitle'),
          message: window.i18n('dialogClearAllDataDeletionFailedDesc'),
          okTheme: BchatButtonColor.Danger,
          okText: window.i18n('deviceOnly'),
          onClickOk: async () => {
            await deleteDbLocally();
            window.restart();
          },
        })
      );
      return;
    }

    if (potentiallyMaliciousSnodes.length > 0) {
      const snodeStr = potentiallyMaliciousSnodes.map(ed25519Str);
      window?.log?.warn(
        'DeleteAccount => forceNetworkDeletion Got some potentially malicious snodes',
        snodeStr
      );
      // close this dialog
      window.inboxStore?.dispatch(updateDeleteAccountModal(null));
      // open a new confirm dialog to ask user what to do
      window.inboxStore?.dispatch(
        updateConfirmModal({
          title: window.i18n('dialogClearAllDataDeletionFailedTitle'),
          message: window.i18n('dialogClearAllDataDeletionFailedMultiple', [
            potentiallyMaliciousSnodes.join(', '),
          ]),
          messageSub: window.i18n('dialogClearAllDataDeletionFailedTitleQuestion'),
          okTheme: BchatButtonColor.Danger,
          okText: window.i18n('deviceOnly'),
          onClickOk: async () => {
            await deleteDbLocally();
            window.restart();
          },
        })
      );
      return;
    }

    // We removed everything on the network successfully (no malicious node!). Now delete the stuff we got locally
    // without sending a last configuration message (otherwise this one will still be on the network)
    await deleteDbLocally();
    window.restart();
  } catch (error) {
    // if an error happened, it's not related to the delete everything on network logic as this is handled above.
    // this could be a last sync configuration message not being sent.
    // in all case, we delete everything, and restart
    window?.log?.error(
      'Something went wrong deleting all data:',
      error && error.stack ? error.stack : error
    );
    try {
      await deleteDbLocally();
    } catch (e) {
      window?.log?.error(e);
    }
    window.restart();
  }
}

export const DeleteAccountModal = () => {
  const [isLoading, setIsLoading] = useState(false);

  const dispatch = useDispatch();

  const onDeleteEverythingLocallyOnly = async () => {
    if (!isLoading) {
      setIsLoading(true);
      try {
        window.log.warn('Deleting everything on device but keeping network data');

        await sendConfigMessageAndDeleteEverything();
      } catch (e) {
        window.log.warn(e);
      } finally {
        setIsLoading(false);
      }
    }
  };
  const onDeleteEverythingAndNetworkData = async () => {
    if (!isLoading) {
      setIsLoading(true);
      try {
        window.log.warn('Deleting everything including network data');
        await deleteEverythingAndNetworkData();
      } catch (e) {
        window.log.warn(e);
      } finally {
        setIsLoading(false);
      }
    }
  };

  /**
   * Performs specified on close action then removes the modal.
   */
  const onClickCancelHandler = useCallback(() => {
    dispatch(updateDeleteAccountModal(null));
  }, []);

  const [clearStep, setClearStep] = useState<'choose' | 'device' | 'network'>('choose');
  const closeIfIdle = () => {
    if (!isLoading) {
      onClickCancelHandler();
    }
  };
  useKey('Escape', () => closeIfIdle(), undefined, [true, isLoading]);

  let card: JSX.Element;
  if (clearStep === 'device') {
    card = (
      <ConfirmCard
        icon="erase"
        iconSize={31}
        title={window.i18n('clearAllDataTitle')}
        message={window.i18n('clearDeviceDataConfirm')}
        secondaryText={window.i18n('cancel')}
        onSecondary={closeIfIdle}
        dangerText={window.i18n('clear')}
        onDanger={() => void onDeleteEverythingLocallyOnly()}
        loading={isLoading}
      />
    );
  } else if (clearStep === 'network') {
    card = (
      <ConfirmCard
        icon="avatarX"
        evenOdd={true}
        title={window.i18n('deleteEntireAccount')}
        message={window.i18n('clearNetworkDataConfirm')}
        secondaryText={window.i18n('cancel')}
        onSecondary={closeIfIdle}
        dangerText={window.i18n('clear')}
        onDanger={() => void onDeleteEverythingAndNetworkData()}
        loading={isLoading}
      />
    );
  } else {
    card = (
      <ConfirmCard
        className="confirm-card--choice"
        icon="erase"
        iconSize={33}
        title={window.i18n('clearAllData')}
        message={window.i18n('deleteAccountWarning')}
        secondaryText={window.i18n('deviceOnly')}
        onSecondary={() => setClearStep('device')}
        dangerText={window.i18n('entireAccount')}
        onDanger={() => setClearStep('network')}
      />
    );
  }
  return (
    <div className="bchat-dialog modal confirm-overlay">
      <div
        className="bchat-confirm-wrapper"
        onMouseDown={e => {
          if (e.target === e.currentTarget) {
            closeIfIdle();
          }
        }}
      >
        {card}
      </div>
    </div>
  );
};
