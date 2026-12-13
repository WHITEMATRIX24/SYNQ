'use client';
// Last resort, when even the root layout fails: its own document, so no app styles or fonts; plain and
// self-contained, in the person's Synq theme (or the device's colours).
import { useEffect } from 'react';

const css = `
:root { color-scheme: light dark; --fg: light-dark(#0d0d0d, #f2f2f3); --bg: light-dark(#e6e6e9, #09090a); --card: light-dark(#fff, #151517); }
body { margin: 0; min-height: 100dvh; display: grid; place-items: center; padding: 24px; box-sizing: border-box; background: var(--bg); color: var(--fg); font-family: system-ui, sans-serif; }
main { width: min(420px, 100%); padding: 32px; box-sizing: border-box; border-radius: 30px; background: var(--card); display: flex; flex-direction: column; gap: 14px; }
h1 { margin: 0; font-size: 30px; font-weight: 600; letter-spacing: -0.03em; }
p { margin: 0; opacity: 0.7; line-height: 1.45; }
.b { height: 46px; padding: 0 22px; border-radius: 999px; border: 0; font: inherit; font-weight: 700; cursor: pointer; display: grid; place-items: center; text-decoration: none; }
.d { background: var(--fg); color: var(--bg); }
.g { background: transparent; color: var(--fg); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--fg) 25%, transparent); }`;

export default function GlobalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  // the person's own Synq theme when this device remembers it, else the device's colours
  let scheme = 'light dark';
  try { if (typeof window !== 'undefined') { const s = localStorage.getItem('synq-theme'); if (s === 'dark' || s === 'light') scheme = s; } } catch {}
  return (
    <html lang="en" style={{ colorScheme: scheme }} suppressHydrationWarning>
      <body>
        <title>Synq · Something went wrong</title>
        <style>{css}</style>
        <main>
          <h1>Synq couldn’t load</h1>
          <p>Something went wrong on our side. Check your connection and try again; your saved work is safe.</p>
          <button className="b d" onClick={() => retry()}>Try again</button>
          {/* a full page load on purpose: the app's own navigation is what failed */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a className="b g" href="/">Go to home</a>
          {error.digest && <p>Reference: {error.digest}</p>}
        </main>
      </body>
    </html>
  );
}
