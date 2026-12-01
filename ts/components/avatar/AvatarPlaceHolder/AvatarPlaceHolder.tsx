import classNames from 'classnames';
import { getInitials } from '../../../util/getInitials';
import { getOurPubKeyStrFromCache } from '../../../bchat/utils/User';

type Props = {
  diameter: number;
  name: string;
  pubkey: string;
  isGroup?: boolean;
};

// do not do this on every avatar, just cache the values so we can reuse them accross the app
// key is the pubkey, value is the hash
export const cachedHashes = new Map<string, number>();

export const avatarPlaceholderColors = [
  {
    bgColor: '#9A58CD',
    bodyColor: '#623882',
  },
  {
    bgColor: '#A9D1FD',
    bodyColor: '#3C7ABD',
  },
  {
    bgColor: '#FFE5A6',
    bodyColor: '#BA8555',
  },
  {
    bgColor: '#CE413B',
    bodyColor: '#802A2A',
  },

  // '#FE64A3',
  // '#00B1FF',
  // '#673AB7',
  // '#E91E63',
  // '#9C27B0',
];


/**
 * initials on a chamfered tile instead of the illustrated placeholder.
 * Our own avatar gets the green variant.
 */
const InitialsAvatar = (props: Props) => {
  const { pubkey, diameter, isGroup, name } = props;
  const isSelf = !!pubkey && pubkey === getOurPubKeyStrFromCache();
  const initials = isGroup && !name ? '' : getInitials(name);

  return (
    <div
      className={classNames('initials-avatar', isSelf && 'initials-avatar--self', isGroup && 'initials-avatar--group')}
      style={{ width: diameter, height: diameter, fontSize: Math.max(10, Math.round(diameter * 0.34)) }}
    >
      <span className="initials-avatar__initials">{initials}</span>
      {isGroup && (
        // Figma "User Account 2" (5296:31137): outline two-person mark, light grey with a dark outline
        <svg className="initials-avatar__group-badge" viewBox="0 0 14.85 11.2" aria-hidden="true">
          <path
            d="M5.155 0C3.843 0 2.811 1.186 2.811 2.598C2.811 4.01 3.843 5.195 5.155 5.195C6.467 5.195 7.499 4.01 7.499 2.598C7.499 1.186 6.467 0 5.155 0ZM5.155 0.625C6.087 0.625 6.874 1.486 6.874 2.598C6.874 3.709 6.087 4.57 5.155 4.57C4.223 4.57 3.436 3.709 3.436 2.598C3.436 1.486 4.223 0.625 5.155 0.625ZM10.624 1.812C9.98 1.812 9.459 2.099 9.128 2.517C8.798 2.935 8.645 3.469 8.645 4C8.645 4.53 8.798 5.064 9.128 5.482C9.459 5.9 9.98 6.187 10.624 6.187C11.734 6.187 12.602 5.185 12.602 4C12.602 2.814 11.734 1.812 10.624 1.812ZM10.624 2.437C11.354 2.437 11.977 3.114 11.977 4C11.977 4.885 11.354 5.562 10.624 5.562C10.156 5.562 9.844 5.381 9.619 5.095C9.394 4.81 9.27 4.407 9.27 4C9.27 3.593 9.394 3.189 9.619 2.904C9.844 2.619 10.156 2.437 10.624 2.437ZM5.155 5.934C2.872 5.934 0.843 7.397 0.121 9.563L0.055 9.761C-0.176 10.454 0.353 11.187 1.083 11.187H9.227C9.957 11.187 10.486 10.454 10.255 9.761L10.189 9.563C9.467 7.397 7.438 5.934 5.155 5.934ZM5.155 6.559C7.171 6.559 8.958 7.847 9.596 9.76L9.662 9.958C9.764 10.264 9.549 10.562 9.227 10.562H1.083C0.761 10.562 0.546 10.264 0.648 9.958L0.714 9.76C1.352 7.848 3.139 6.559 5.155 6.559ZM10.624 6.831C10.367 6.831 10.114 6.854 9.869 6.898C9.757 6.916 9.664 6.993 9.625 7.099C9.586 7.205 9.607 7.324 9.681 7.41C9.754 7.496 9.868 7.535 9.979 7.514C10.189 7.476 10.405 7.456 10.624 7.456C12.225 7.456 13.641 8.478 14.149 9.996L14.202 10.154C14.272 10.364 14.129 10.562 13.908 10.562H11.096C10.983 10.561 10.878 10.62 10.821 10.717C10.764 10.814 10.764 10.935 10.821 11.032C10.878 11.13 10.983 11.189 11.096 11.187H13.908C14.537 11.187 14.994 10.554 14.795 9.957L14.742 9.798C14.15 8.028 12.491 6.831 10.624 6.831Z"
            fill="currentColor"
          />
        </svg>
      )}
    </div>
  );
};

export const AvatarPlaceHolder = (props: Props) => {
  return <InitialsAvatar {...props} />;
};
