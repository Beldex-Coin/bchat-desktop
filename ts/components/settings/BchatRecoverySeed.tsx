// import React from 'react';

import { BchatSeedModal } from '../dialog/BchatSeedModal';
import { useSelector } from 'react-redux';
import { getRecoveryPhraseDialog } from '../../state/selectors/modal';
import { BchatWrapperModal } from '../BchatWrapperModal';

// import { BchatButton, BchatButtonColor, BchatButtonType } from '../basic/BchatButton';
// import { BchatIcon } from '../icon';
import { BchatSettingCategory } from './BchatSettings';
import { showSettingsSection } from '../../state/ducks/section';
import { displayPasswordModal } from './section/CategoryPrivacy';
import { SpacerLG } from '../basic/Text';
import { BchatButtonColor } from '../basic/BchatButton';
import { BchatIcon } from '../icon/BchatIcon';
import { isNewDesign } from '../../theme/newDesign';
import { useEnterKey } from '../../hooks/useEnterKey';


export const BchatRecoverySeed = (props: any) => {

  //  const [verify, setVerify] = useState(false)
  const recoveryPhraseModalState = useSelector(getRecoveryPhraseDialog);
  const isDark = isNewDesign();
  // Enter = OK on the Set Password card
  useEnterKey(
    () => {
      window.inboxStore?.dispatch(showSettingsSection(BchatSettingCategory.Privacy));
      displayPasswordModal('set', props.onPasswordUpdated);
    },
    { enabled: !props.passwordLock, skipWhenPopupOpen: true }
  );

  if (props.passwordLock) {
    return <BchatSeedModal {...recoveryPhraseModalState} />;
  }

  const onClickOkHandler = () => {
    window.inboxStore?.dispatch(showSettingsSection(BchatSettingCategory.Privacy));
    displayPasswordModal('set', props.onPasswordUpdated);
  };

  const onClickCancelHandler = () => {
  window.inboxStore?.dispatch(showSettingsSection(BchatSettingCategory.Chat));
};

  return (
    <BchatWrapperModal title={''} showExitIcon={false} showHeader={false}
    // dark: Figma 1:38756 "Set Password" card
    additionalClassName="card-dialog set-password-access"
    okButton={{
      text: window.i18n('ok'),
      onClickOkHandler,
      color: BchatButtonColor.Primary,
    }}
    cancelButton={{
      text: window.i18n('cancel'),
      status: true,
      onClickCancelHandler
    }}
    iconShow={true}
    customIcon={
      isDark ? (
        <BchatIcon iconType="lock" iconSize={34} iconColor="var(--pal-t-ebebeb)" />
      ) : (
        <BchatIcon iconType="enablePasswordIcon" iconSize={26} />
      )
    }
    >
      {/* <div className="bchat-modal__centered"> */}
        <div className="bchat-modal-setPasswordAccess">
          <div className="contentbox">
            <div className="header">{window.i18n('setPassword')}</div>
            <SpacerLG />
            <div className='fontSemiBold'>
              {window.i18n('setPasswordDesc')}{' '}
              <span className='span'>{window.i18n('setPasswordPath')}</span> 
            </div>
            {/* <div className="fontSemiBold">Settings -&gt; Privacy -&gt; Set Account Password.</div> */}
          </div>
        </div>
      {/* </div> */}
    </BchatWrapperModal>
  );
};

// const WarningUnSetPassword = (props:any) => <div className='bchat-settings-warnUnsetpass'>
//   <div className='bchat-settings-warnUnsetpass-contentbox'>
//     <BchatIcon iconType="info" iconSize={60} iconColor="blue" />
//     <div className='fontSemiBold'>{window.i18n('setPassword')}</div>
//     <div>Set a Password before accessing the Recovery Phrase. You can set your password from </div>
//     <div className='fontSemiBold'>Settings -&gt; Privacy -&gt; Set Account Password.</div>
//     <div style={{padding: '15px 74px 0'}}>
//     <BchatButton
//       text={"ok"}
//        onClick={()=>{window.inboxStore?.dispatch(showSettingsSection(BchatSettingCategory.Privacy));
//         displayPasswordModal('set', props.onPasswordUpdated);
//         setVerify(true)
//         }}
//       buttonType={BchatButtonType.Brand}
//       buttonColor={BchatButtonColor.Green}
//     />
//     </div>
//   </div>

// </div>
