// The close on an attachment thumbnail in the message box: a dark circle with a light cross (white
// theme: a light circle, dark cross) inside a thin outline, so it shows on white and on black
// pictures alike (clear_dark_theme / clear_wht_theme). The colours come from the theme
// (--attach-close-ring / -inner / -line in _theme_rules.scss).
const RING =
  'M10.0052 1.66602C5.40307 1.66602 1.67188 5.39721 1.67188 9.99935C1.67188 14.6015 5.40307 18.3327 10.0052 18.3327C14.6073 18.3327 18.3385 14.6015 18.3385 9.99935C18.3385 5.39721 14.6073 1.66602 10.0052 1.66602ZM13.1555 12.2657C13.4 12.5095 13.4 12.9052 13.1555 13.1497C13.0333 13.2719 12.8734 13.3327 12.7135 13.3327C12.5537 13.3327 12.3938 13.2719 12.2716 13.1497L10.0052 10.8833L7.73886 13.1497C7.61661 13.2719 7.45674 13.3327 7.29688 13.3327C7.13701 13.3327 6.97714 13.2719 6.85489 13.1497C6.61039 12.9059 6.61039 12.5102 6.85489 12.2657L9.12124 9.99935L6.85489 7.733C6.61111 7.48922 6.61111 7.09353 6.85489 6.84903C7.09939 6.60525 7.49508 6.60525 7.73886 6.84903L10.0052 9.11538L12.2716 6.84903C12.5153 6.60525 12.911 6.60525 13.1555 6.84903C13.3993 7.09353 13.3993 7.48922 13.1555 7.733L10.8892 9.99935L13.1555 12.2657Z';
const INNER =
  'M15.0052 9.99935C15.0052 12.7608 12.7666 14.9993 10.0052 14.9993C7.24378 14.9993 5.00521 12.7608 5.00521 9.99935C5.00521 7.23793 7.24378 4.99935 10.0052 4.99935C12.7666 4.99935 15.0052 7.23793 15.0052 9.99935Z';

export const AttachmentCloseIcon = ({ size = 20 }: { size?: number }) => (
  <svg
    className="attachment-close-icon"
    width={size}
    height={size}
    viewBox="0 0 20 20"
    fill="none"
    aria-hidden="true"
  >
    {/* the outline first: the shapes drawn over it leave only its outer half showing */}
    <path d={INNER} stroke="var(--attach-close-line, #333)" />
    <path d={RING} stroke="var(--attach-close-line, #333)" />
    <path d={INNER} fill="var(--attach-close-inner, #d9d9d9)" />
    <path d={RING} fill="var(--attach-close-ring, #0b0b0b)" />
  </svg>
);
