import { useCallback, useState } from 'react';

// tslint:disable-next-line: no-submodule-imports
import useInterval from 'react-use/lib/useInterval';
import { DisappearingTimerIcon } from '../icon/DisappearingTimerIcon';

type Props = {
  expirationLength: number;
  expirationTimestamp: number | null;
  isCorrectSide: boolean;
};

const msLeft = (expirationTimestamp: number | null) =>
  Math.max((expirationTimestamp || 0) - Date.now(), 0);

/**
 * Beside a disappearing message (as on BChat Android): the timer ring, its hand stepping back round
 * as the time runs out - no count.
 */
export const ExpireTimer = (props: Props) => {
  const { expirationLength, expirationTimestamp, isCorrectSide } = props;

  const [timeLeft, setTimeLeft] = useState(() => msLeft(expirationTimestamp));
  const update = useCallback(() => {
    if (expirationTimestamp) {
      setTimeLeft(msLeft(expirationTimestamp));
    }
  }, [expirationTimestamp]);

  // often enough for the hand's 12 steps, also on a 5 second timer
  useInterval(update, 200);

  if (!(isCorrectSide && expirationLength && expirationTimestamp)) {
    return null;
  }

  return (
    <span className="expire-timer">
      <DisappearingTimerIcon
        remaining={timeLeft / expirationLength}
        iconSize={20}
        color="var(--pal-t-ebebeb)"
      />
    </span>
  );
};
