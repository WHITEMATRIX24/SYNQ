// The loading screen. The White Matrix logo builds tile by tile, the tiles fall into one tile, and the Synq mark
// spins in around it: Synq, made of White Matrix. Server-rendered so it paints with the first HTML. The head script
// in the root layout turns it on for every full page load; <SplashGate/> lifts it.
// Every moving part is an HTML box animated on transform and opacity only, so the compositor runs it and a busy
// main thread (hydration) can't make it stutter. Positions are in the logo's own 723 × 411 units; CSS does the maths.
import type { CSSProperties } from 'react';
import { SYNQ, WM_TILES } from '@/lib/brand';

const arc = (d: string) => (
  <svg viewBox={SYNQ.viewBox}><path d={d} fill="none" stroke="currentColor" strokeWidth={SYNQ.stroke} strokeLinecap="round" /></svg>
);

export function Splash() {
  return (
    <div className="splash" aria-hidden="true">
      <div className="sp-stage">
        <div className="sp-wm">
          <i className="sp-br l" />
          <i className="sp-br r" />
          {WM_TILES.map((t, i) => (
            <i key={i} className={`sp-t${t.row ? ' m' : ''}${t.round ? ` c${t.round}` : ''}`} style={{ '--x': t.x, '--y': t.y } as CSSProperties} />
          ))}
          <span className="sp-sol">solutions</span>
        </div>
        <div className="sp-mark">
          <span className="sp-arc a">{arc(SYNQ.arcA)}</span>
          <span className="sp-arc b">{arc(SYNQ.arcB)}</span>
          <i className="sp-tile" />
        </div>
        <div className="sp-under">
          <p className="sp-word">{[...'synq'].map((c, i) => <span key={i} style={{ '--i': i } as CSSProperties}>{c}</span>)}</p>
          <p className="sp-tag">Powering White Matrix</p>
          <i className="sp-load" />
        </div>
        {/* Safari and the home-screen app don't paint a page until it holds ~200 characters of text (or has fully
            loaded), so without this the splash stays a black screen while the page loads behind it. Clipped, unseen. */}
        <p className="sr-only">
          Synq is opening. Attendance, daily tasks, ratings and incentive sprints for the White Matrix team are loading
          behind this screen, so your page is ready the moment the intro ends. Synq, powering White Matrix: one place
          for the work your team does every day.
        </p>
      </div>
    </div>
  );
}
