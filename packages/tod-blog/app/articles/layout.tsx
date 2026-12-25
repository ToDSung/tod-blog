import Script from 'next/script';

import type { ReactNode } from 'react';

const GOOGLE_ANALYTICS_ID = 'G-XZM21RRKT4';

interface ArticlesLayoutProps {
  children: ReactNode;
}

const ArticlesLayout = ({ children }: ArticlesLayoutProps) => {
  return (
    <div className='mx-auto w-full max-w-3xl px-2 py-8 text-start font-sans'>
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
