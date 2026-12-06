'use client';
// Outside the app frame (sign-in pages, or when the frame itself failed): the card on its own.
import { useEffect } from 'react';
import Link from 'next/link';
import { Backdrop, Icon } from '@/components/views';
import { SynqLogo } from '@/components/brand';

export default function ErrorPage({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <>
      <Backdrop />
      <main className="auth">
        <div className="auth-card">
          <SynqLogo />
          <h1>Something went wrong</h1>
          <p className="muted">{error.message.includes('migration') ? error.message : 'The page could not load. Check your connection and try again.'}</p>
          <button className="btn dark wide" onClick={() => retry()}>Try again</button>
          <Link className="btn ghost wide" href="/"><Icon name="left" size={16} />Go to home</Link>
          {error.digest && <p className="muted sm">Reference: <code>{error.digest}</code></p>}
        </div>
      </main>
    </>
  );
}
