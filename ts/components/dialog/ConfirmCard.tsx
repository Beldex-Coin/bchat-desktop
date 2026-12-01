import classNames from 'classnames';
import { BchatButton, BchatButtonColor, BchatButtonType } from '../basic/BchatButton';
import { BchatSpinner } from '../basic/BchatSpinner';
import { BchatIcon, BchatIconType } from '../icon';

type Props = {
  icon: BchatIconType;
  iconColor?: string;
  iconSize?: number;
  evenOdd?: boolean;
  title: string;
  message: string;
  secondaryText: string;
  onSecondary: () => void;
  dangerText: string;
  onDanger: () => void;
  loading?: boolean;
  className?: string;
};

export const ConfirmCard = (props: Props) => {
  const { icon, iconColor = 'var(--pal-t-ebebeb)', iconSize = 28, evenOdd, loading } = props;
  return (
    <div className={classNames('confirm-card', props.className)} role="dialog">
      <div className="confirm-card__row">
        <span className="confirm-card__icon" aria-hidden="true">
          <BchatIcon
            iconType={icon}
            iconSize={iconSize}
            iconColor={iconColor}
            fillRule={evenOdd ? 'evenodd' : undefined}
            clipRule={evenOdd ? 'evenodd' : undefined}
          />
        </span>
        <div className="confirm-card__text">
          <p className="confirm-card__title">{props.title}</p>
          <p className="confirm-card__message">{props.message}</p>
        </div>
      </div>
      <div className="confirm-card__actions">
        <BchatButton
          text={props.secondaryText}
          buttonType={BchatButtonType.Brand}
          buttonColor={BchatButtonColor.Secondary}
          onClick={props.onSecondary}
          disabled={loading}
        />
        <BchatButton
          text={props.dangerText}
          buttonType={BchatButtonType.Brand}
          buttonColor={BchatButtonColor.Danger}
          onClick={props.onDanger}
          disabled={loading}
        />
      </div>
      {loading && (
        <div className="confirm-card__loading">
          <BchatSpinner loading={true} />
        </div>
      )}
    </div>
  );
};
