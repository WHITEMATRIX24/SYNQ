import { Suspense } from 'react';
import type { Metadata, Viewport } from 'next';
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
  appleWebApp: { capable: true, title: 'Synq', statusBarStyle: 'default' },
};
export const viewport: Viewport = { themeColor: '#e6e6e9', viewportFit: 'cover' }; // the toggle updates it when someone picks dark

// Light is the default; dark only if the person chose it. Applied before paint so a dark-mode user never sees a white flash.
// Then the loading screen: it plays every time the app is opened (a new tab, a reload, the home-screen icon), signed
// in or not, never without JS. Moving between pages inside the app never replays it: this only runs on a full load.
const themeScript = `var d=document.documentElement;d.dataset.splash='on';try{if(localStorage.getItem('synq-theme')==='dark'){d.dataset.theme='dark';document.addEventListener('DOMContentLoaded',function(){var m=document.querySelector('meta[name=theme-color]');if(m)m.content='#09090a'})}}catch(e){}`;

// Static itself, so "/" (the app's start page) can be served from the CDN; every other page is dynamic via its sign-in check.
export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={font.variable} data-theme="light" data-scroll-behavior="smooth" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body>
        <BrandDefs />
        <Splash />
        {/* the splash above streams with the first bytes; the page (and its sign-in check) fills in under it */}
        {/* SplashGate sits inside so it only runs once the page has arrived: the intro plays out, then lifts onto a ready page */}
        <Suspense>{isConfigured ? children : <Setup />}<SplashGate /></Suspense>
        <div className="nav-progress" aria-hidden="true" />
        <Toaster />
        <GlassLight />
      </body>
    </html>
  );
}
