// The disappearing message timer beside a message, as on BChat Android: a ring with a hand from the
// centre. The hand starts at 12 o'clock and steps back round the face as the time runs out (12 steps):
// the time left is the solid arc from 12 o'clock round to the hand, the time gone is dotted.
const STEPS = 12;
const SIZE = 16;
const CENTRE = SIZE / 2;
const RADIUS = 6.4;

const pointAt = (step: number) => {
  const angle = (step / STEPS) * 2 * Math.PI;
  return {
    x: CENTRE + RADIUS * Math.sin(angle),
    y: CENTRE - RADIUS * Math.cos(angle),
  };
};

export const DisappearingTimerIcon = (props: {
  /** the share of the time still left, 1 (just sent) to 0 (about to go) */
  remaining: number;
  iconSize: number;
  color: string;
}) => {
  const { remaining, iconSize, color } = props;
  const step = Math.min(STEPS, Math.max(0, Math.ceil(remaining * STEPS)));
  const hand = pointAt(step);
  const top = pointAt(0);
  const dots = Array.from({ length: Math.max(0, STEPS - step - 1) }, (_v, i) => pointAt(step + 1 + i));

  let arc: JSX.Element | null = null;
  if (step >= STEPS) {
    arc = <circle cx={CENTRE} cy={CENTRE} r={RADIUS} stroke={color} strokeWidth={1.4} fill="none" />;
  } else if (step > 0) {
    const largeArc = step > STEPS / 2 ? 1 : 0;
    arc = (
      <path
        d={`M ${top.x} ${top.y} A ${RADIUS} ${RADIUS} 0 ${largeArc} 1 ${hand.x} ${hand.y}`}
        stroke={color}
        strokeWidth={1.4}
        strokeLinecap="round"
        fill="none"
      />
    );
  }

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={iconSize}
      height={iconSize}
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      fill="none"
      className="disappearing-timer-icon"
      aria-hidden="true"
    >
      {arc}
      {dots.map((dot, i) => (
        <circle key={i} cx={dot.x} cy={dot.y} r={0.75} fill={color} />
      ))}
      <line
        x1={CENTRE}
        y1={CENTRE}
        x2={hand.x}
        y2={hand.y}
        stroke={color}
        strokeWidth={1.4}
        strokeLinecap="round"
      />
    </svg>
  );
};
