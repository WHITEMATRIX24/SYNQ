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
  // iOS ignores SVG for the home screen and falls back to a letter, so it gets a PNG (it rounds the corners itself)
  icons: { icon: [{ url: '/favicon.svg', type: 'image/svg+xml' }, { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }], apple: { url: '/icons/apple-touch-icon.png', sizes: '180x180' } },
  appleWebApp: { capable: true, title: 'Synq', statusBarStyle: 'default' },
};
// both colours, so even before any script runs the status bar matches the phone; the theme script then pins the one in use
export const viewport: Viewport = { themeColor: [{ media: '(prefers-color-scheme: light)', color: '#e6e6e9' }, { media: '(prefers-color-scheme: dark)', color: '#09090a' }], viewportFit: 'cover' };

// The theme: the person's own pick (Light or Dark), else the phone's setting, live as the phone switches. Applied before
// paint so nobody sees a flash of the wrong colours; the status-bar colour (theme-color) follows it.
// Then the loading screen: it plays every time the app is opened (a new tab, a reload, the home-screen icon), signed
// in or not, never without JS. Moving between pages inside the app never replays it: this only runs on a full load.
const themeScript = `var d=document.documentElement;d.dataset.splash='on';try{var q=matchMedia('(prefers-color-scheme: dark)'),p=function(){var s=null;try{s=localStorage.getItem('synq-theme')}catch(e){}var t=s==='dark'||s==='light'?s:q.matches?'dark':'light';d.dataset.theme=t;document.querySelectorAll('meta[name=theme-color]').forEach(function(m){m.content=t==='dark'?'#09090a':'#e6e6e9';m.removeAttribute('media')})};p();document.addEventListener('DOMContentLoaded',p);q.addEventListener('change',p);new MutationObserver(function(r){r.some(function(x){return[].some.call(x.addedNodes,function(n){return n.name==='theme-color'&&n.hasAttribute('media')})})&&p()}).observe(document.head,{childList:true})}catch(e){}`;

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
