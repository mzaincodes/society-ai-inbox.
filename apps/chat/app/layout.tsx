import type { Metadata, Viewport } from 'next';
import { Fira_Code, Fira_Sans } from 'next/font/google';
import './globals.css';

const sans = Fira_Sans({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--font-fira-sans', display: 'swap' });
const mono = Fira_Code({ subsets: ['latin'], weight: ['400', '500'], variable: '--font-fira-code', display: 'swap' });

export const metadata: Metadata = { title: 'Society Chat — message the office', description: 'WhatsApp-style chat simulator: text, voice notes and photos go straight to the AI inbox.' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#0b3b38' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
