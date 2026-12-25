import type { Article } from '@/lib/articles';

import SectionArticles from '@/components/SectionArticles';
import { getArticleSections, getArticleTags } from '@/lib/articles';
import { getListMetadata } from '@/lib/metadata';

const getSection = (id: string) => {
  const section = getArticleSections().find(entry => entry.id === id);
  if (!section) throw new Error(`articles-index.json: no section "${id}"`);
  return section;
};

const getListTitle = ({ title, tags }: Article) => {
  const prefix = tags
    .map(({ name }) => `<${name}>`)
    .find(text => title.startsWith(text));
  return prefix ? title.slice(prefix.length).trim() : title;
};

export const getSectionMetadata = (id: string) => {
  const { title, articles } = getSection(id);
  return getListMetadata({
    title,
    description: `Tod Sung 的${title}，共 ${articles.length} 篇`,
    path: `/articles/${id}`,
  });
};

interface SectionPageProps {
  id: string;
}

const SectionPage = ({ id }: SectionPageProps) => {
  const { showExcerpt, articles } = getSection(id);

  return (
    <SectionArticles
      articles={articles.map(article => ({
        slug: article.slug,
        title: getListTitle(article),
        date: article.date,
        description: article.description,
        tags: article.tags,
      }))}
      sectionId={id}
      sections={getArticleSections().map(section => ({
        id: section.id,
        title: section.title,
        tags: getArticleTags(section.articles),
      }))}
      showExcerpt={showExcerpt}
    />
  );
};

export default SectionPage;
