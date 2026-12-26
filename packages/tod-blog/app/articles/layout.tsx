import Script from 'next/script';

import type { ReactNode } from 'react';

const GOOGLE_ANALYTICS_ID = 'G-XZM21RRKT4';

interface ArticlesLayoutProps {
  children: ReactNode;
}

const ArticlesLayout = ({ children }: ArticlesLayoutProps) => {
  return (
    <div className='mx-auto w-full max-w-5xl px-2 pt-12 pb-24 text-start font-sans [text-autospace:normal] sm:px-0 [&_code]:[text-autospace:no-autospace]'>
      {children}
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${GOOGLE_ANALYTICS_ID}`}
      />
      <Script id='google-analytics'>
        {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());
gtag('config', '${GOOGLE_ANALYTICS_ID}');`}
      </Script>
    </div>
  );
};

export default ArticlesLayout;
