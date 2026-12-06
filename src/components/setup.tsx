// Full-screen cards outside the app frame: setup (until Supabase keys exist) and sign-in.
import Link from 'next/link';
import { LoginForm } from './client';
import { Backdrop, Icon } from './views';
import { PoweredBy, SynqLogo } from './brand';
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

export function AuthScreen({ title, sub, area }: { title: string; sub: string; area: 'main' | 'admin' | 'intern' }) {
  return (
    <>
      <Backdrop />
      <main className="auth">
        <div className="auth-card">
          <SynqLogo />
          <h1>{title}</h1>
          <p className="muted">{sub}</p>
          {area === 'intern' && <span className="chip solid auth-tag">Intern portal</span>}
          <LoginForm area={area} />
          <p className="muted sm auth-help">Forgot your password? Ask {area === 'admin' ? 'your system owner' : 'the super admin'} to reset it.</p>
          {area === 'main' && <Link className="auth-switch" href="/intern">Intern? Sign in on the intern portal <Icon name="right" size={14} /></Link>}
          {area === 'intern' && <Link className="auth-switch" href="/login"><Icon name="left" size={14} /> Not an intern? Team sign in</Link>}
        </div>
        <footer className="auth-foot"><PoweredBy /></footer>
      </main>
    </>
  );
}
