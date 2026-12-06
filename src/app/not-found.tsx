import Link from 'next/link';
import { Backdrop, Icon } from '@/components/views';
import { SynqLogo } from '@/components/brand';

export default function NotFound() {
  return (
    <>
      <Backdrop />
      <main className="auth">
        <div className="auth-card">
          <SynqLogo />
          <h1>Page not found</h1>
          <p className="muted">This page doesn&apos;t exist, or you don&apos;t have access to it.</p>
          <Link className="btn dark wide" href="/"><Icon name="left" size={16} />Take me home</Link>
        </div>
      </main>
    </>
  );
}
