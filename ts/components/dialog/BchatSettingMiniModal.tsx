import classNames from 'classnames';
import { useState } from 'react';
import useKey from 'react-use/lib/useKey';
import { useEnterKey } from '../../hooks/useEnterKey';
import { BchatButton, BchatButtonColor, BchatButtonType } from '../basic/BchatButton';
// import { useKey } from 'react-use';
import { BchatIcon } from '../icon';
import { SettingMiniModalState } from '../../state/ducks/modalDialog';

export const BchatSettingMiniModal = (props: SettingMiniModalState) => {
  const [select, setSelect] = useState(props?.selectedItem||'');
  const data=props?.content || []
  // Optional: a note describing whichever option is currently selected, updating live as the
  // user clicks through the radio list (before they confirm). Only rendered when the caller
  // passes `descriptions` (parallel to `content` by index) - the Font Size picker doesn't, so it
  // keeps the plain radio list with no note.
  const descriptions = props?.descriptions;
  const hasNotes = !!descriptions && descriptions.length > 0;
  const selectedIndex = data.findIndex(option => option.value === select);
  useKey('Escape', () => props?.onClose?.(), undefined, [true, props?.onClose]);
  // Enter saves the picked option, like Save
  useEnterKey(() => props?.onClick(select));

  // Figma 1:34208 "Font Size" picker - radio rows in a boxed list, the
  // picked row framed in green, the saved value tagged "Active", Cancel / Save underneath.
  const saved = props?.selectedItem || '';
  return (
    <div className="bchat-dialog modal option-picker-overlay">
      <div
        className="bchat-confirm-wrapper"
        onMouseDown={e => {
          if (e.target === e.currentTarget) {
            props?.onClose?.();
          }
        }}
      >
        <div className="option-picker" role="dialog" aria-label={props?.headerName}>
          <p className="option-picker__title">{props?.headerName}</p>
          <div className="option-picker__box">
          <div className="option-picker__list" role="radiogroup">
            {data.map((item: { value: string; label: string }, i: number) => (
              <div
                key={item.value}
                role="radio"
                aria-checked={select === item.value}
                className={classNames('option-picker__option', select === item.value && 'is-selected')}
                onClick={() => setSelect(item.value)}
              >
                <span className="radio-dot" aria-hidden="true" />
                <span className="option-picker__label">
                  {item.label}
                  {props?.contentSuffixes?.[i] && (
                    <span className="option-picker__suffix"> {props.contentSuffixes[i]}</span>
                  )}
                </span>
                {saved === item.value && (
                  <span className="option-picker__active">{window.i18n('pickerActive')}</span>
                )}
              </div>
            ))}
          </div>
          </div>
          {hasNotes && (
            <div className="option-picker__note">
              <BchatIcon iconType="noteInfo" iconSize={24} iconColor="var(--pal-t-acacac)" />
              <div className="option-picker__note-text">
                {descriptions?.map((description, i) => (
                  <span
                    key={i}
                    aria-hidden={i !== selectedIndex}
                    className={classNames(i !== selectedIndex && 'is-hidden')}
                  >
                    {description}
                  </span>
                ))}
              </div>
            </div>
          )}
          <div className="option-picker__actions">
            <BchatButton
              text={window.i18n('cancel')}
              buttonType={BchatButtonType.Brand}
              buttonColor={BchatButtonColor.Secondary}
              onClick={props?.onClose}
            />
            <BchatButton
              text={props?.confirmButtonText || window.i18n('save')}
              buttonType={BchatButtonType.Brand}
              buttonColor={BchatButtonColor.Primary}
              onClick={() => props?.onClick(select)}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
