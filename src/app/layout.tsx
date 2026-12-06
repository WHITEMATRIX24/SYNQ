import type { Metadata, Viewport } from 'next';
import { connection } from 'next/server';
import { Manrope } from 'next/font/google';
import { isConfigured } from '@/lib/env';
import { GlassLight, SplashGate, Toaster } from '@/components/client';
import { Setup } from '@/components/setup';
import { BrandDefs } from '@/components/brand';
import { Splash } from '@/components/splash';
import './globals.css';

const font = Manrope({ subsets: ['latin'], variable: '--font', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'Synq', template: '%s · Synq' },
  description: 'Synq by White Matrix: attendance, daily tasks, ratings and incentive sprints.',
  icons: { icon: '/favicon.svg' },
};
export const viewport: Viewport = { themeColor: '#e6e6e9', viewportFit: 'cover' }; // the toggle updates it when someone picks dark

// Light is the default; dark only if the person chose it. Applied before paint so a dark-mode user never sees a white flash.
// Then the loading screen: it plays on the first page load in an hour (so not on every new tab), never without JS.
const themeScript = `try{var d=document.documentElement;if(localStorage.getItem('synq-theme')==='dark'){d.dataset.theme='dark';document.addEventListener('DOMContentLoaded',function(){var m=document.querySelector('meta[name=theme-color]');if(m)m.content='#09090a'})}var n=Date.now();if(n-(+localStorage.getItem('synq-splash')||0)>36e5){localStorage.setItem('synq-splash',''+n);d.dataset.splash='on'}}catch(e){}`;

// Every page is per-user and the Supabase keys may only exist at runtime, so never prerender.
export default async function RootLayout({ children }: LayoutProps<'/'>) {
  await connection();
  return (
    <html lang="en" className={font.variable} data-theme="light" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body>
        <BrandDefs />
        <Splash />
        {isConfigured ? children : <Setup />}
        <div className="nav-progress" aria-hidden="true" />
        <Toaster />
        <GlassLight />
        <SplashGate />
      </body>
    </html>
  );
}
