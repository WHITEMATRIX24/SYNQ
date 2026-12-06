// Full-screen cards outside the app frame: setup (until Supabase keys exist) and sign-in.
import Link from 'next/link';
import { ViewTransition } from 'react';
import { LoginForm } from './client';
import { Backdrop } from './views';
import { PoweredBy, SynqLogo, SynqMark } from './brand';
import { SUPABASE_PUBLIC_KEY, SUPABASE_SECRET_KEY, SUPABASE_URL } from '@/lib/env';

// Shown instead of the app until the Supabase keys are in .env.local.
export function Setup() {
  return (
    <>
      <Backdrop />
      <main className="auth">
        <div className="auth-card wide">
          <SynqLogo />
          <h1>Connect Supabase</h1>
          <p className="muted">Synq stores everything in your Supabase project. Three steps and you are in:</p>
          <ul className="env-check">
            {[['Project URL', SUPABASE_URL], ['Publishable key', SUPABASE_PUBLIC_KEY], ['Secret key', SUPABASE_SECRET_KEY]].map(([k, v]) => (
              <li key={k} className={v ? 'ok' : ''}><span>{v ? '✓' : '○'}</span>{k}{v ? ' — found in .env.local' : ' — missing'}</li>
            ))}
          </ul>
          <ol className="steps">
            <li>Paste <code>supabase/setup-all.sql</code> into your project’s SQL editor and run it once (or <code>npx supabase db push</code>).</li>
            <li>Copy <code>.env.example</code> to <code>.env.local</code> and fill in the project URL, publishable key and secret key, then restart <code>npm run dev</code>.</li>
            <li>Create the super admin: <code>node --env-file=.env.local scripts/create-superadmin.mjs</code></li>
          </ol>
          <p className="muted sm">Full steps are in README.md.</p>
        </div>
      </main>
    </>
  );
}

// Sign in: paper on top (the mark, the greeting), an ink sheet below (which door, the form), like the phone dashboard.
export function AuthScreen({ title, sub, area }: { title: string; sub: string; area: 'main' | 'admin' | 'intern' }) {
  return (
    <>
      <Backdrop />
      <main className="auth signin">
        <div className="auth-card signin">
          <div className="auth-hero">
            <span className="logo hero" aria-hidden="true"><SynqMark size={54} /></span>
            <h1>{title}</h1>
            <p className="muted">{sub}</p>
          </div>
          <div className="auth-sheet">
            {area !== 'admin' && (
              <nav className="seg door" aria-label="Sign in as">
                {([['main', '/login', 'Team'], ['intern', '/intern', 'Intern']] as const).map(([a, href, label]) => (
                  <Link key={a} href={href} className={area === a ? 'on' : undefined} aria-current={area === a ? 'page' : undefined} replace>
                    {/* one named pill: switching doors slides it across */}
                    {area === a && <ViewTransition name="door-pill" share="pill-morph" default="none"><span className="seg-pill" aria-hidden="true" /></ViewTransition>}
                    <span className="seg-text">{label}</span>
                  </Link>
                ))}
              </nav>
            )}
            <LoginForm area={area} />
            <p className="muted sm auth-help">Forgot your password? Ask {area === 'admin' ? 'your system owner' : 'the super admin'} to reset&nbsp;it.</p>
          </div>
        </div>
        <footer className="auth-foot"><PoweredBy /></footer>
      </main>
    </>
  );
}
