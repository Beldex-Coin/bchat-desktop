import React, { useState } from 'react';
import { EmptyContactsArt } from '../../icon/EmptyContactsArt';
import { useDispatch, useSelector } from 'react-redux';
import { BchatIdEditable } from '../../basic/BchatIdEditable';
import { BchatSpinner } from '../../basic/BchatSpinner';
import { MemberListItem } from '../../MemberListItem';


import { setOverlayMode, showLeftPaneSection } from '../../../state/ducks/section';
import { getPrivateContactsPubkeys } from '../../../state/selectors/conversations';
import { MainViewController } from '../../MainViewController';
import useKey from 'react-use/lib/useKey';
import { BchatIcon } from '../../icon/BchatIcon';
import { getConversationController } from '../../../bchat/conversations';
import { BchatButton, BchatButtonColor, BchatButtonType } from '../../basic/BchatButton';
import { Loader } from '../../BchatWrapperModal';


export const OverlayClosedGroup = () => {
  const dispatch = useDispatch();
  const privateContactsPubkeys = useSelector(getPrivateContactsPubkeys);
  // const pathCon = useSelector(getIsOnline);
  // const isOnline = useNetworkStatus();
  // const heightValidation = (!pathCon && isOnline) || (!pathCon && !isOnline);
  // FIXME autofocus inputref on mount
  const [groupName, setGroupName] = useState('');
  const [loading, setLoading] = useState(false);
  const [selectedMemberIds, setSelectedMemberIds] = useState<Array<string>>([]);
  const [currentSearchTerm, setCurrentSearchTerm] = useState('');
  const [filteredNames, setFilteredNames] = useState<Array<string>>(privateContactsPubkeys);

  function closeOverlay() {
    dispatch(setOverlayMode(undefined));
    // back to the chats section (as the Social Group overlay does), so the main view doesn't keep
    // showing the Secret Group illustration after Esc
    dispatch(showLeftPaneSection(0));
  }

  function handleSelectMember(memberId: string) {
    if (selectedMemberIds.includes(memberId)) {
      return;
    }

    setSelectedMemberIds([...selectedMemberIds, memberId]);
  }

  function handleUnselectMember(unselectId: string) {
    setSelectedMemberIds(
      selectedMemberIds.filter(id => {
        return id !== unselectId;
      })
    );
  }
  const handleSearch = (event: React.ChangeEvent<HTMLInputElement>) => {
    const value = event.target.value;
    setCurrentSearchTerm(value);
    setFilteredNames(
      value
        ? privateContactsPubkeys.filter((pubkey: any) => {
            const convo = getConversationController().get(pubkey);
            const memberName = convo?.getNickname() || convo?.getName() || convo?.getProfileName();
            return memberName?.toLowerCase().includes(value.toLowerCase());
          })
        : privateContactsPubkeys
    );
  };

  async function onEnterPressed() {
    if (loading) {
      window?.log?.warn('Closed group creation already in progress');
      return;
    }
    setLoading(true);
    const groupCreated = await MainViewController.createClosedGroup(groupName, selectedMemberIds);

    if (groupCreated) {
      closeOverlay();
      dispatch(showLeftPaneSection(0));
      dispatch(setOverlayMode(undefined));
      return;
    }
    setLoading(false);
  }

  useKey('Escape', closeOverlay);

  const title = window.i18n('newSecretGroup');
  // const buttonText = window.i18n('done');
  const subtitle = window.i18n('createSecretGroupNamePrompt');
  const placeholder = window.i18n('createSecretGroupPlaceholder');

  const noContactsForClosedGroup = privateContactsPubkeys.length === 0;

  // Figma 73:4300 / 421:2 "empty contact": title, "Secret Group Name" field, "Select
  // Contacts" search, 60px contact rows with green square checkboxes (or the "No contacts Yet!" art),
  // Create pinned to the bottom - grey until a name is typed and a contact is picked. Same logic.
  const canCreate =
    !noContactsForClosedGroup && groupName.trim().length > 0 && selectedMemberIds.length > 0;
  return (
    <div className="module-left-pane-overlay secret-group-overlay">
      <div className="secret-group-overlay__body">
        <div className="secret-group-overlay__title">{title}</div>
        <div className="secret-group-overlay__label">{subtitle}</div>
        <div className="create-group-name-input">
          <BchatIdEditable
            editable={!noContactsForClosedGroup}
            placeholder={placeholder}
            value={groupName}
            isGroup={true}
            maxLength={32}
            onChange={setGroupName}
            onPressEnter={onEnterPressed}
            dataTestId="new-closed-group-name"
          />
        </div>
        <div className="secret-group-overlay__label secret-group-overlay__label--contacts">
          {window.i18n('selectContacts')}
        </div>
        <div className="bchat-search-input">
          <div className="search">
            <BchatIcon iconSize={20} iconType="search" />
          </div>
          <input
            value={currentSearchTerm}
            onChange={e => {
              handleSearch(e);
            }}
            placeholder={window.i18n('searchContact')}
            maxLength={26}
            disabled={noContactsForClosedGroup}
          />
        </div>
        {loading && (
          <Loader>
            <BchatSpinner loading={loading} />
          </Loader>
        )}
        {/* no contacts at all, or none matching the search: the same "No contacts Yet!" state */}
        {noContactsForClosedGroup || filteredNames.length === 0 ? (
          <div className="secret-group-overlay__empty">
            <EmptyContactsArt className="secret-group-overlay__empty-art" />
            <div className="secret-group-overlay__empty-text">{window.i18n('noContactsYet')}</div>
          </div>
        ) : (
          <div className="secret-group-overlay__list">
            {filteredNames.map((memberPubkey: string) => (
              <MemberListItem
                pubkey={memberPubkey}
                isSelected={selectedMemberIds.some(m => m === memberPubkey)}
                key={memberPubkey}
                onSelect={selectedMember => {
                  handleSelectMember(selectedMember);
                }}
                onUnselect={unselectedMember => {
                  handleUnselectMember(unselectedMember);
                }}
              />
            ))}
          </div>
        )}
      </div>
      <div className="buttonBox">
        <BchatButton
          buttonColor={BchatButtonColor.Primary}
          buttonType={BchatButtonType.Brand}
          text={window.i18n('create')}
          disabled={!canCreate}
          dataTestId="next-button"
          onClick={onEnterPressed}
        />
      </div>
    </div>
  );
};
