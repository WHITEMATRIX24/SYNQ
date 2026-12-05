import type { Metadata, Viewport } from 'next';
import { connection } from 'next/server';
import { Manrope } from 'next/font/google';
import { isConfigured } from '@/lib/env';
import { GlassLight, Toaster } from '@/components/client';
import { Setup } from '@/components/setup';
import './globals.css';

const font = Manrope({ subsets: ['latin'], variable: '--font', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'Synq', template: '%s · Synq' },
  description: 'Synq daily tracker: attendance, tasks and ratings.',
  icons: { icon: '/favicon.svg' },
};
export const viewport: Viewport = { themeColor: '#e6e6e9', viewportFit: 'cover' }; // the toggle updates it when someone picks dark

// Light is the default; dark only if the person chose it. Applied before paint so a dark-mode user never sees a white flash.
const themeScript = `try{if(localStorage.getItem('synq-theme')==='dark'){document.documentElement.dataset.theme='dark';document.addEventListener('DOMContentLoaded',function(){var m=document.querySelector('meta[name=theme-color]');if(m)m.content='#09090a'})}}catch(e){}`;

// Every page is per-user and the Supabase keys may only exist at runtime, so never prerender.
export default async function RootLayout({ children }: LayoutProps<'/'>) {
  await connection();
  return (
    <html lang="en" className={font.variable} data-theme="light" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body>
        {isConfigured ? children : <Setup />}
        <div className="nav-progress" aria-hidden="true" />
        <Toaster />
        <GlassLight />
      </body>
    </html>
  );
}
