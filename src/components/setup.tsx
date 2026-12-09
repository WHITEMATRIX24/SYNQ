// Full-screen cards outside the app frame: setup (until Supabase keys exist) and sign-in.
import type { ReactNode } from 'react';
import { LoginForm } from './client';
import { Backdrop } from './views';
import { DoorHero, DoorSheet } from './doors';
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
function AuthFrame({ hero, children }: { hero: ReactNode; children: ReactNode }) {
  return (
    <>
      <Backdrop />
      <main className="auth signin">
        <div className="auth-card signin">
          <div className="auth-hero">
            <span className="logo hero" aria-hidden="true"><SynqMark size={54} /></span>
            {hero}
          </div>
          <div className="auth-sheet">{children}</div>
        </div>
        <footer className="auth-foot"><PoweredBy /></footer>
      </main>
    </>
  );
}

/** A door with one way in, no Team/Intern switch: the super admin's (/admin) and the clients' (/client). */
export function AuthScreen({ title, sub, area = 'admin', help = 'your system owner' }: { title: string; sub: string; area?: 'admin' | 'client'; help?: string }) {
  return (
    <AuthFrame hero={<><h1>{title}</h1><p className="muted">{sub}</p></>}>
      <LoginForm area={area} />
      <p className="muted sm auth-help">Forgot your password? Ask {help} to reset&nbsp;it.</p>
    </AuthFrame>
  );
}

/** The Team and Intern doors, rendered once by their shared layout so switching between them never rebuilds the screen. */
export function DoorScreen() {
  return <AuthFrame hero={<DoorHero />}><DoorSheet /></AuthFrame>;
}
