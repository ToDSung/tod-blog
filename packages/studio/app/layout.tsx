import '@/styles/globals.css';

import Toaster from '@tod-workspace/ui/components/Toaster';
import { Suspense } from 'react';

import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import TopBar from '@/components/TopBar';
import StudioProvider from '@/state/StudioProvider';

export const metadata: Metadata = {
  title: 'Studio',
  // Without an icon, the browser asks for /favicon.ico on every URL change.
  icons: { icon: 'data:,' },
};

interface RootLayoutProps {
  children: ReactNode;
}

const RootLayout = ({ children }: RootLayoutProps) => {
  return (
    <html className='dark' lang='zh-Hant-TW' style={{ colorScheme: 'dark' }}>
      <body>
        <StudioProvider>
          <Suspense>
            <div className='flex h-dvh flex-col overflow-hidden'>
              <TopBar />
              {children}
            </div>
          </Suspense>
        </StudioProvider>
        <Toaster position='bottom-center' theme='dark' />
      </body>
    </html>
  );
};

export default RootLayout;
