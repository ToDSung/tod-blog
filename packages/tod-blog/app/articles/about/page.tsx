import MarkdownRenderer from '@tod-workspace/ui/composed/MarkdownRenderer';

import ArticleTabs from '@/components/ArticleTabs';
import { ABOUT_TAB, getArticleTabs, getArticlesIntro } from '@/lib/articles';
import { getListMetadata } from '@/lib/metadata';

export const metadata = getListMetadata({
  title: ABOUT_TAB.title,
  description: 'Tod Sung 的個人文章',
  path: `/articles/${ABOUT_TAB.id}`,
});

const AboutPage = () => (
  <>
    <ArticleTabs currentId={ABOUT_TAB.id} tabs={getArticleTabs()} />
    <h1 className='mt-8 text-3xl leading-tight font-bold'>{ABOUT_TAB.title}</h1>
    <MarkdownRenderer className='mt-6 max-w-[40ic] text-pretty'>
      {getArticlesIntro()}
    </MarkdownRenderer>
  </>
);

export default AboutPage;
