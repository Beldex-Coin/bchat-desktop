import  { useCallback, useState } from 'react';

// tslint:disable-next-line: no-submodule-imports
import useInterval from 'react-use/lib/useInterval';
import CountdownIcon from '../icon/CountdownIcon';

type Props = {
  expirationLength: number;
  expirationTimestamp: number | null;
  isCorrectSide: boolean;
};


export const ExpireTimer = (props: Props) => {
  const { expirationLength, expirationTimestamp, isCorrectSide } = props;

  const initialTimeLeft = Math.max(Math.round(((expirationTimestamp || 0) - Date.now()) / 1000), 0);
  const [timeLeft, setTimeLeft] = useState(initialTimeLeft);
  const update = useCallback(() => {
    if (expirationTimestamp) {
      const newTimeLeft = Math.max(Math.round((expirationTimestamp - Date.now()) / 1000), 0);
      if (newTimeLeft !== timeLeft) {
        setTimeLeft(newTimeLeft);
      }
    }
  }, [expirationTimestamp, timeLeft, setTimeLeft]);

  const updateFrequency = 500;
  useInterval(update, updateFrequency);

  if (!(isCorrectSide && expirationLength && expirationTimestamp)) {
    return null;
  }

  // Figma 1:7726: time left in a #1a1a1a box (seconds under a minute, then m / h / d) with
  // the countdown icon beside it
  const shortLeft =
    timeLeft <= 60
      ? `${timeLeft}`
      : timeLeft < 3600
      ? `${Math.ceil(timeLeft / 60)}m`
      : timeLeft < 86400
      ? `${Math.ceil(timeLeft / 3600)}h`
      : `${Math.ceil(timeLeft / 86400)}d`;
  return (
    <span className="expire-timer">
      <span className="expire-timer__count">{shortLeft}</span>
      {/* while the last seconds count down (5, 4, 3, ...) the stopwatch's hand turns */}
      <CountdownIcon
        iconSize={22}
        color="var(--pal-t-ebebeb)"
        spinning={timeLeft > 0 && timeLeft <= 60}
      />
    </span>
  );
};
