// "No contacts Yet!" picture of the Secret Group screen (Figma 5808:4030 white / 5296:3794 dark): two
// contact cards (a square avatar and a name bar each), two crosses and two dots. 200 x 81.45 ->
// 267 x 109px. The colours come from the theme (--empty-art-* in _theme_rules.scss).
const CARD = 'M0 0H123V33H0Z';
const AVATAR = 'M0 0H12.571L16 3.429V16H0Z';
const DOT =
  'M1.651 0.168C2.94 -0.322 4.386 0.297 4.921 1.568C5.455 2.839 4.887 4.306 3.635 4.885C2.786 5.278 1.79 5.176 1.037 4.619C0.285 4.062 -0.104 3.139 0.024 2.211C0.152 1.284 0.776 0.5 1.651 0.168Z';
const CROSS =
  'M14.044 0.851L8.228 6.667L7.376 5.816L13.192 0L14.044 0.851ZM13.195 14.044L7.379 8.228L8.23 7.377L14.046 13.193L13.195 14.044ZM6.667 8.228L0.851 14.044L0 13.192L5.816 7.376L6.667 8.228ZM5.819 6.667L0.003 0.851L0.854 0L6.67 5.816L5.819 6.667Z';

export const EmptyContactsArt = ({ className }: { className?: string }) => (
  <svg
    className={className}
    width="267"
    height="109"
    viewBox="-1 -1 202.03 83.45"
    fill="none"
    aria-hidden="true"
  >
    {/* the card at the back, up and to the end */}
    <path
      d={CARD}
      transform="translate(77.03 11.47)"
      fill="var(--empty-art-card)"
      stroke="var(--empty-art-line)"
    />
    <path d={AVATAR} transform="translate(89.5 20.47)" fill="var(--empty-art-avatar)" />
    <rect x="116.09" y="26.47" width="71" height="5" fill="var(--empty-art-bar)" />
    {/* its lower start corner fades behind the front card */}
    <rect x="72.76" y="34.47" width="49.75" height="36.91" fill="var(--empty-art-veil)" />
    {/* the front card */}
    <path
      d={CARD}
      transform="translate(0 37.47)"
      fill="var(--empty-art-card)"
      stroke="var(--empty-art-line)"
    />
    <path d={AVATAR} transform="translate(10.01 46.47)" fill="var(--empty-art-avatar)" />
    <rect x="35.01" y="52.47" width="71" height="5" fill="var(--empty-art-bar)" />
    <path d={DOT} transform="translate(49.11 0)" fill="var(--empty-art-dot)" />
    <path d={DOT} transform="translate(147.13 76.32)" fill="var(--empty-art-dot)" />
    <path d={CROSS} transform="translate(25.68 8.21)" fill="var(--empty-art-cross)" />
    <path d={CROSS} transform="translate(170.4 61.07)" fill="var(--empty-art-cross)" />
  </svg>
);
