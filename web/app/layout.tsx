import type { Metadata, Viewport } from 'next';
import Script from 'next/script';
import './globals.css';
import { AppProvider } from '@/components/app-state';
import { UIProvider } from '@/components/ui-state';
import { CalendarProvider } from '@/components/calendar-state';
import { AppShell } from '@/components/app-shell';

export const metadata: Metadata = {
  title: 'TimeBridge: Time Zone Converter',
  description: 'Convert between any two time zones. Search by city or zone name (MST, PST, WAT…). Defaults to Provo, Utah Mountain Time to Nigeria. Handles daylight saving automatically. Works offline.',
  manifest: '/manifest.webmanifest',
  icons: { icon: { url: '/icons/favicon.svg', type: 'image/svg+xml' }, apple: '/icons/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'TimeBridge', statusBarStyle: 'black-translucent' },
  other: { 'apple-mobile-web-app-capable': 'yes' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#171412',
};

// Set the saved theme before the first paint so light-theme users never see a dark flash.
const THEME_SCRIPT = `try{var t=localStorage.getItem('timebridge-theme')==='light'?'light':'dark';document.documentElement.dataset.theme=t;if(t==='light'){var m=document.querySelector('meta[name="theme-color"]');m&&m.setAttribute('content','#FFFFFF')}}catch(e){document.documentElement.dataset.theme='dark'}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <AppProvider>
          <UIProvider>
            <CalendarProvider>
              <AppShell>{children}</AppShell>
            </CalendarProvider>
          </UIProvider>
        </AppProvider>
        {/* Privacy-friendly visitor stats (GoatCounter) */}
        <Script src="https://gc.zgo.at/count.js" data-goatcounter="https://boluwatife.goatcounter.com/count" strategy="afterInteractive" />
      </body>
    </html>
  );
}
