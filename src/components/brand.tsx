// Brand marks. <BrandDefs/> (root layout) defines each shape once per document and every logo is a <use> of it,
// so a page that shows the White Matrix logo still carries its 131 tiles once. Colours are CSS variables, which
// <use> instances inherit, so the same symbols sit on light, dark and ink surfaces.
// No client state and no server-only imports: safe in server and client components alike.
import { SYNQ, WM, WM_BRACKETS, WM_TILES, tilePath } from '@/lib/brand';

const row = (r: 0 | 1) => WM_TILES.filter((t) => t.row === r).map(tilePath).join('');

export function BrandDefs() {
  return (
    // display:none would break the gradient, so it is a zero-size box instead (.brand-defs)
    <svg className="brand-defs" aria-hidden="true" focusable="false">
      <defs>
        {/* teal into indigo, top to bottom, like the White Matrix logo's two rows */}
        <linearGradient id="synq-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--mark-b)' }} />
          <stop offset="1" style={{ stopColor: 'var(--mark-a)' }} />
        </linearGradient>
      </defs>
      <symbol id="synq-mark" viewBox={SYNQ.iconBox}>
        <g fill="none" stroke="currentColor" strokeWidth={SYNQ.stroke} strokeLinecap="round">
          <path d={SYNQ.arcA} />
          <path d={SYNQ.arcB} />
        </g>
        <path d={SYNQ.tile} fill="url(#synq-grad)" />
      </symbol>
      <symbol id="wm-logo" viewBox={`0 0 ${WM.w} ${WM.h}`}>
        <path d={WM_BRACKETS} style={{ fill: 'var(--wm-teal)' }} />
        <path d={row(0)} style={{ fill: 'var(--wm-teal)' }} />
        <path d={row(1)} style={{ fill: 'var(--wm-matrix)' }} />
      </symbol>
    </svg>
  );
}

/** The Synq mark: two sync arcs that read as a Q, with a White Matrix tile for its tail. The arcs take currentColor. */
export function SynqMark({ size = 28 }: { size?: number }) {
  return <svg width={size} height={size} aria-hidden="true" focusable="false"><use href="#synq-mark" /></svg>;
}

/** The mark in its ink tile beside the wordmark: the sign-in, setup and error screens. */
export function SynqLogo() {
  return (
    <span className="synq-logo">
      <span className="logo big"><SynqMark size={40} /></span>
      <span className="synq-word">synq</span>
    </span>
  );
}

export function WhiteMatrixLogo({ width = 96 }: { width?: number }) {
  return (
    <svg className="wm-logo" width={width} height={Math.round((width * WM.h) / WM.w)} role="img" aria-label="White Matrix" focusable="false">
      <use href="#wm-logo" />
    </svg>
  );
}

export function PoweredBy() {
  return <p className="powered"><span>Powered by</span><WhiteMatrixLogo width={84} /></p>;
}
