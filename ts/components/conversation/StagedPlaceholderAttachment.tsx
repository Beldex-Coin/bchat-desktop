import React from 'react';
import { BchatIcon } from '../icon';

interface Props {
  onClick: () => void;
}

export class StagedPlaceholderAttachment extends React.Component<Props> {
  public render() {
    const { onClick } = this.props;

    // Green square "+" (Figma 1:48628)
    return (
      <div className="module-staged-placeholder-attachment" role="button" onClick={onClick}>
        <BchatIcon iconType="newChat" iconSize={22} iconColor="var(--pal-t-1bb51e)" />
      </div>
    );
  }
}
