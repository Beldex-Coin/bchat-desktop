// import Slider from 'rc-slider';
import  { useState } from 'react';
// tslint:disable-next-line: no-submodule-imports

import useUpdate from 'react-use/lib/useUpdate';
import { BchatSettingsItemWrapper } from './BchatSettingListItem';
// import { BchatIconButton } from '../icon';

// import Dropdown from 'react-dropdown';
// import 'react-dropdown/style.css';

// import Select from 'react-select'
import { useDispatch } from 'react-redux';
import { SettingMiniModal } from '../../state/ducks/modalDialog';
import { BchatIcon } from '../icon';


// const options = [
//   { value: 50, label: '50%' },
//   { value: 75, label: '75%' },
//   {value: 100, label: '100%'},
//   {value: 125, label: '125%'},
//   { value: 150, label: '150%' },

// ]
const option = [
  { value: '50', label: '50%' },
  { value: '75', label: '75%' },
  { value: '80', label: '80%' },
  { value: '100', label: '100%' },
  { value: '125', label: '125%' },
  { value: '150', label: '150%' },
]

const DEFAULT_ZOOM = '80';

export const ZoomingBchatSlider = (props: { onSliderChange?: (value: number) => void }) => {
  // 80% is the default zoom until the user picks another one (keep in sync with preload.js).
  // Intended (product decision, Dec 2026): it applies to existing users who never picked a zoom too.
  const currentValueFromSettings = window.getSettingValue('zoom-factor-setting') || Number(DEFAULT_ZOOM);
  const forceUpdate = useUpdate();
  // const zoomSize=options.filter((item)=>item.value===currentValueFromSettings)
  const [value, setValue] = useState(currentValueFromSettings);
  const dispatch = useDispatch()
  // const [value,setValue]=useState(zoomSize)

  // const handleSlider = (valueToForward:any) => {    
  //   props?.onSliderChange?.(valueToForward.value);
  //   window.setSettingValue('zoom-factor-setting', valueToForward.value);
  //   setValue(valueToForward)
  //   window.updateZoomFactor();
  //   forceUpdate();
  // };

  const handleSlider = (valueToForward: any) => {
    props?.onSliderChange?.(valueToForward);
    window.setSettingValue('zoom-factor-setting', valueToForward);
    setValue(valueToForward)
    window.updateZoomFactor();
    dispatch(SettingMiniModal(null))
    forceUpdate();

  };

  // const customStyles = {
  //   option: (provided: any, state: any) => ({
  //     ...provided,
  //     // borderBottom: '1px dotted pink',
  //     // color: state.isSelected ? '#128b17' : 'var(--color-text)',
  //     color: state.isSelected ? 'var(--color-text)' : 'var(--color-text)',
  //     backgroundColor: state.isFocused ?"#00B504":null,
  //     textAlign:'center',
  //     padding:"10 2",

  //   }),


  //   singleValue: (provided:any, state:any) => ({
  //     ...provided,
  //     opacity : state.isDisabled ? 0.5 : 1,
  //     transition : 'opacity 300ms',
  //     color:"var(--color-text)",



  //   }),
  //   container:(provided:any) => ({
  //     ...provided,
  //     backgroundColor:"transparent",
  //       }),
  //   control:(provided:any) => ({
  //     ...provided,
  //     backgroundColor:"var(--color-inboxBgColor)",
  //     border:"none",
  //     outline:"none",
  //     width:"90px" 
  //   }),
  //   indicatorSeparator:(provided:any) => ({
  //     ...provided,
  //    display:"none"
  //   }),
  //   menu:(provided:any,) => ({
  //     ...provided,
  //     backgroundColor:"var(--color-inboxBgColor)",
  //     zIndex:10000
  //   }),
  // }
  function displayPopUp() {
    dispatch(
      SettingMiniModal({
        headerName: window.i18n('zoomFactorSettingTitle'),
        // the default level is marked "80% (Default)"
        content: option.map(item =>
          item.value === DEFAULT_ZOOM
            ? { ...item, label: `${item.label} ${window.i18n('defaultSuffix')}` }
            : item
        ),
        selectedItem: String(value),
        onClose: () => dispatch(SettingMiniModal(null)),
        onClick: (e: any) => {
          handleSlider(e)
        },
      })
    )
  }
  return (
    <BchatSettingsItemWrapper title={window.i18n('zoomFactorSettingTitle')} inline={true} iconType='zoom'>
      {/* <div className="slider-wrapper">
        <Slider
          dots={true}
          step={20}
          min={60}
          max={200}
          defaultValue={currentValueFromSettings}
          onAfterChange={handleSlider}  
        /> 

        <div className="slider-info">
          <p>{currentValueFromSettings}%</p>
        </div>
      </div> */}
      {/* <div className="bchat-settings-item__selection"> */}
      <div className="bchat-settings-item__dropdownValue" onClick={() => displayPopUp()}>
        {/* <Select
      styles={customStyles}
        options={options}
         value={value}
        onChange={(e)=>handleSlider(e)}
        isSearchable={false}
        placeholder={""}
    /> */}
        <div>
          {value}%{String(value) === DEFAULT_ZOOM ? ` ${window.i18n('defaultSuffix')}` : ''}
        </div>
        <BchatIcon iconSize="small" iconType="chevron" iconRotation={270} flipInRtl={true} />

      </div>


    </BchatSettingsItemWrapper>
  );
};
