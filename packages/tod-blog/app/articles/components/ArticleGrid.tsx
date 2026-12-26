import type { ReactNode } from 'react';

interface ArticleGridProps {
  title: string;
  backLink: ReactNode;
  info: ReactNode;
  related?: ReactNode;
  children: ReactNode;
}

const ArticleGrid = ({
  title,
  backLink,
  info,
  related,
  children,
}: ArticleGridProps) => (
  <div className='lg:grid lg:grid-cols-[minmax(0,40ic)_minmax(13rem,1fr)] lg:gap-x-16'>
    <article>
      <header>
        <div className='mb-6 lg:hidden'>{backLink}</div>
        <h1 className='text-3xl leading-tight font-bold text-balance'>
          {title}
        </h1>
        <div className='mt-4 text-sm text-muted-foreground lg:hidden'>
          {info}
        </div>
      </header>
      <div className='mt-10 lg:mt-8'>{children}</div>
    </article>
    {/* The negative margin and padding keep overflow from cutting off focus rings. */}
    <aside
      className={`${related ? '' : 'max-lg:hidden'} lg:sticky lg:top-[6.2rem] lg:-mx-1 lg:max-h-[calc(100dvh-6.2rem)] lg:self-start lg:overflow-y-auto lg:px-1 lg:pt-2 lg:pb-6`}
    >
      <div className='hidden lg:block'>
        {backLink}
        <div className='mt-10.5 text-sm text-muted-foreground'>{info}</div>
      </div>
      {related}
    </aside>
  </div>
);

export default ArticleGrid;
