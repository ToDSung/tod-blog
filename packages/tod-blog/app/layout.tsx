import '@/styles/globals.css';

import ThemeProvider from '@tod-workspace/ui/theme/ThemeProvider';
import { Caveat } from 'next/font/google';

import type { ReactNode } from 'react';

import Navbar from '@/app/components/Navbar';

export const generateMetadata = async () => {
  return {
    metadataBase: new URL('https://tod-blog.vercel.app'),
    title: "Tod's personal blog",
    description: 'This is a personal blog created by Tod Sung from Taiwan',
    openGraph: {
      title: "Tod's personal blog",
      description: 'This is a personal blog created by Tod Sung from Taiwan',
      type: 'website',
      emails: 'wlunareve@gmail.com',
      locale: 'zh-tw',
    },
    verification: {
      google: '9JFlPPjMcTWCa_ePEuHyFvlCv8LS2xZkeK3alcNc_oE',
    },
  };
};

const caveat = Caveat({
  subsets: ['latin'],
});

interface RootLayoutProps {
  children: ReactNode;
}

const RootLayout = ({ children }: RootLayoutProps) => {
  return (
    <html suppressHydrationWarning lang='zh-Hant-TW'>
      <head />
      <body className={caveat.className}>
        <ThemeProvider>
          <main
            id='app'
            className='flex min-h-screen justify-center px-2 text-justify'
          >
            <Navbar />
            <div className='relative mt-[3.2rem] flex w-full justify-center sm:w-[80vw]'>
              {children}
            </div>
          </main>
        </ThemeProvider>
      </body>
    </html>
  );
};

export default RootLayout;
