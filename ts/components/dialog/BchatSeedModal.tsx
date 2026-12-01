import  { useEffect, useState } from 'react';

import { ToastUtils } from '../../bchat/utils';
import { SpacerSM } from '../basic/Text';
import { recoveryPhraseModal } from '../../state/ducks/modalDialog';
import { useDispatch } from 'react-redux';
import { getCurrentRecoveryPhrase } from '../../util/storage';
import { BchatButton, BchatButtonColor, BchatButtonType } from '../basic/BchatButton';
import RecoveryPhraseIcon from '../icon/RecoveryPhraseIcon';
import { BchatIcon } from '../icon';
import { useEnterKey } from '../../hooks/useEnterKey';
// import { BchatToolTip } from '../leftpane/ActionsPanel';


interface SeedProps {
  recoveryPhrase: string;
  onClickCopy?: () => any;
}

const Seed = (props: SeedProps) => {
  const { recoveryPhrase, onClickCopy } = props;
  const i18n = window.i18n;
  const dispatch = useDispatch();
  // The "Never Give your Seed to Anyone!" warning (Figma 1:32394) comes first; the seed
  // only shows after "Yes, I'm Sure!". Resets every time the Recovery Phrase page is opened.
  const [seedWarningAccepted, setSeedWarningAccepted] = useState(false);
  // Enter = "Yes, I'm Sure!" on the warning (not while a popup is open over the page)
  useEnterKey(() => setSeedWarningAccepted(true), {
    enabled: !seedWarningAccepted,
    skipWhenPopupOpen: true,
  });

  const copyRecoveryPhrase = (recoveryPhraseToCopy: string) => {
    window.clipboard.writeText(recoveryPhraseToCopy);
    ToastUtils.pushCopiedToClipBoard();
    if (onClickCopy) {
      onClickCopy();
    }
    dispatch(recoveryPhraseModal(null));
  };

  // Figma 1:32965: 602px card centred in the page - Inter title, two-colour page icon,
  // mono seed in a #111 / #444 box, amber note, Copy. Figma also draws a Share button; the app has
  // no share action, so it is left out.
  if (!seedWarningAccepted) {
    return (
      <div className="seed-page">
        <div className="seed-warning-card">
          <span className="seed-warning-card__icon" aria-hidden="true">
            <BchatIcon iconType="warning" iconSize={59} iconColor="var(--pal-t-f0af13)" />
          </span>
          <div className="seed-warning-card__label">{i18n('importantTitle')}</div>
          <div className="seed-warning-card__title">{i18n('neverGiveSeedWarning')}</div>
          <p className="seed-warning-card__body">{i18n('neverInputSeedWarning')}</p>
          <p className="seed-warning-card__body">{i18n('confirmAccessSeedQuestion')}</p>
          <BchatButton
            className="bchat-button--glow"
            text={i18n('yesImSure')}
            buttonType={BchatButtonType.Brand}
            buttonColor={BchatButtonColor.Primary}
            onClick={() => setSeedWarningAccepted(true)}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="seed-page">
      <div className="seed-card">
        <div className="seed-card__title">{i18n('recoveryPhrase')}</div>
        <span className="seed-card__icon" aria-hidden="true">
          <RecoveryPhraseIcon iconSize={77} />
        </span>
        <div data-testid="recovery-phrase-seed-modal" className="seed-card__seed" dir="ltr">
          {recoveryPhrase}
        </div>
        <p className="seed-card__note">{window.i18n('CopyYourRecoverySeed...')}</p>
        <div className="seed-card__buttons">
          <BchatButton
            text={window.i18n('editMenuCopy')}
            buttonType={BchatButtonType.Brand}
            buttonColor={BchatButtonColor.Primary}
            iconSize={20}
            iconType={'copy'}
            onClick={() => {
              copyRecoveryPhrase(recoveryPhrase);
            }}
          />
        </div>
      </div>
    </div>
  );
};

interface ModalInnerProps {
  onClickOk?: () => any;
}

const BchatSeedModalInner = (props: ModalInnerProps) => {
  const { onClickOk } = props;
  const [loadingPassword, setLoadingPassword] = useState(true);
  const [loadingSeed, setLoadingSeed] = useState(true);
  const [recoveryPhrase, setRecoveryPhrase] = useState('');

  useEffect(() => {
    setTimeout(() => (document.getElementById('seed-input-password') as any)?.focus(), 100);
    void checkHasPassword();
    void getRecoveryPhrase();
  }, []);
  const checkHasPassword = async () => {
    if (!loadingPassword) {
      return;
    }
    setLoadingPassword(false);
  };

  const getRecoveryPhrase = async () => {
    if (recoveryPhrase) {
      return false;
    }
    const newRecoveryPhrase = getCurrentRecoveryPhrase();
    setRecoveryPhrase(newRecoveryPhrase);
    setLoadingSeed(false);

    return true;
  };

  return (
    <>
      {!loadingSeed && (
        <>
          <SpacerSM />
          <Seed recoveryPhrase={recoveryPhrase} onClickCopy={onClickOk} />
        </>
      )}
    </>
  );
};

export const BchatSeedModal = BchatSeedModalInner;
