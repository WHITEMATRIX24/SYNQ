'use client';
import { Backdrop } from '@/components/views';
import { SynqLogo } from '@/components/brand';

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <>
      <Backdrop />
      <main className="auth">
        <div className="auth-card">
          <SynqLogo />
          <h1>Something went wrong</h1>
          <p className="muted">{error.message.includes('migration') ? error.message : 'The page could not load. Check your connection and try again.'}</p>
          <button className="btn dark wide" onClick={reset}>Try again</button>
        </div>
      </main>
    </>
  );
}
