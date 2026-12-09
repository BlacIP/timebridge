/* Icons lucide-react doesn't have: the TimeBridge mark and platform logos. */
import type { SVGProps } from 'react';

export function BrandMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" {...props}>
      <circle className="brand-ring" cx="24" cy="24" r="15" fill="none" strokeWidth="6" />
      <path d="M24 9 A 15 15 0 0 0 24 39" fill="none" stroke="#F97316" strokeWidth="6" strokeLinecap="round" />
      <path d="M24 9 A 15 15 0 0 1 24 39" fill="none" stroke="#4ADE80" strokeWidth="6" strokeLinecap="round" />
      <line className="brand-hand" x1="24" y1="24" x2="15" y2="24" strokeWidth="3.5" strokeLinecap="round" />
      <line className="brand-hand" x1="24" y1="24" x2="31" y2="28" strokeWidth="3.5" strokeLinecap="round" />
      <circle className="brand-hand-fill" cx="24" cy="24" r="2.5" />
    </svg>
  );
}

export function AppleLogo(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M11.182.008C11.148-.03 9.923.023 8.857 1.18c-1.066 1.156-.902 2.482-.878 2.516.024.034 1.52.087 2.475-1.258.955-1.345.762-2.391.728-2.43Zm3.314 11.733c-.048-.096-2.325-1.234-2.113-3.422.212-2.189 1.675-2.789 1.698-2.854.023-.065-.597-.79-1.254-1.157a3.692 3.692 0 0 0-1.563-.434c-.108-.003-.483-.095-1.254.116-.508.139-1.653.589-1.968.607-.316.018-1.256-.522-2.267-.665-.647-.125-1.333.131-1.824.328-.49.196-1.422.754-2.074 2.237-.652 1.482-.311 3.83-.067 4.56.244.729.625 1.924 1.273 2.796.576.984 1.34 1.667 1.659 1.899.319.232 1.219.386 1.843.067.502-.308 1.408-.485 1.766-.472.357.013 1.061.154 1.782.539.571.197 1.111.115 1.652-.105.541-.221 1.324-1.059 2.238-2.758.347-.79.505-1.217.473-1.282Z" />
    </svg>
  );
}

export function AndroidLogo(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...props}>
      <path d="M17.6 9.48l1.84-3.18c.16-.31.04-.69-.26-.85-.29-.15-.65-.06-.83.22l-1.88 3.24a11.46 11.46 0 0 0-8.94 0L5.65 5.67c-.19-.29-.58-.38-.87-.2-.28.18-.37.54-.22.83L6.4 9.48A10.81 10.81 0 0 0 1 18h22a10.81 10.81 0 0 0-5.4-8.52ZM7 15.25a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5Zm10 0a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5Z" />
    </svg>
  );
}

/** A phone with a download arrow: the old app's "save to phone" button. */
export function PhoneDownload(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      <rect width="14" height="20" x="5" y="2" rx="2.5" />
      <path d="M12 7v6" /><path d="m9.5 10.5 2.5 2.5 2.5-2.5" />
      <path d="M9.5 18h5" />
    </svg>
  );
}
