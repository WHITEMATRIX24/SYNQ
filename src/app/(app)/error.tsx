'use client';
// A page that fails to load: the frame stays usable, the content area says what happened and offers a retry.
import { useEffect } from 'react';
import Link from 'next/link';
import { Icon } from '@/components/views';

export default function AppError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  const setup = error.message.includes('migration') || error.message.includes('Database not ready');
  return (
    <>
      <div className="head"><h1>{setup ? 'The database isn’t ready' : 'This page didn’t load'}</h1></div>
      <section className="card state-card" role="alert">
        <span className="state-icon"><Icon name="activity" size={22} /></span>
        <p className="muted">{setup ? error.message : 'Something went wrong while loading it. Check your connection and try again. Your saved work is safe.'}</p>
        <div className="state-actions">
          <button className="btn dark" onClick={() => retry()}><Icon name="history" size={16} />Try again</button>
          <Link className="btn ghost" href="/"><Icon name="left" size={16} />Go to home</Link>
        </div>
        {error.digest && <p className="muted sm">Reference: <code>{error.digest}</code></p>}
      </section>
    </>
  );
}
