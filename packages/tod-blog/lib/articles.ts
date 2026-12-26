import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import articlesIndex from '@/content/articles-index.json';
import { CONTENT_DIR, readMarkdown } from '@/lib/frontmatter';
import { NOVELS_SECTION } from '@/lib/novels';

const ARTICLES_DIR = path.join(CONTENT_DIR, 'articles');

export interface ArticleTag {
  slug: string;
  name: string;
}

export interface Article {
  slug: string;
  title: string;
  description: string;
  date: string;
  tags: ArticleTag[];
  related: string[];
  content: string;
}

export interface ArticleSection {
  id: string;
  title: string;
  showExcerpt: boolean;
  articles: Article[];
}

export type ArticleTab = Pick<ArticleSection, 'id' | 'title'> & {
  tags: ArticleTag[];
};

interface ArticlesIndex {
  sections: (Omit<ArticleSection, 'articles'> & { slugs: string[] })[];
  tags: ArticleTag[];
}

const INDEX: ArticlesIndex = articlesIndex;

const NOVELS_TAB: ArticleTab = {
  id: NOVELS_SECTION.id,
  title: NOVELS_SECTION.title,
  tags: [],
};

export const ABOUT_TAB: ArticleTab = { id: 'about', title: '關於', tags: [] };

const findRepeated = (values: string[]) =>
  values.filter((value, index) => values.indexOf(value) !== index);

export const getArticle = (slug: string): Article => {
  const fileName = `${slug}.md`;
  const { content, fields, fail, readText, readDate } = readMarkdown(
    ARTICLES_DIR,
    fileName
  );

  const readTags = (field: string) => {
    const value = fields[field];
    const names: string[] =
      Array.isArray(value) &&
      value.length > 0 &&
      value.every(name => typeof name === 'string')
        ? value
        : fail(field, 'a non-empty array of strings');

    const [repeated] = findRepeated(names);
    if (repeated)
      throw new Error(
        `${fileName}: tag "${repeated}" is written more than once`
      );

    return names.map(name => {
      const tag = INDEX.tags.find(entry => entry.name === name);
      if (!tag)
        throw new Error(
          `${fileName}: tag "${name}" is not in articles-index.json`
        );
      return tag;
    });
  };

  const readRelated = (field: string) => {
    const value = fields[field];
    const slugs: string[] =
      Array.isArray(value) && value.every(slug => typeof slug === 'string')
        ? value
        : fail(field, 'an array of article slugs, or [] when there are none');

    const [repeated] = findRepeated(slugs);
    if (repeated !== undefined)
      throw new Error(
        `${fileName}: related "${repeated}" is written more than once`
      );

    return slugs;
  };

  return {
    slug,
    title: readText('title'),
    description: readText('description'),
    date: readDate('date'),
    tags: readTags('tags'),
    related: readRelated('related'),
    content,
  };
};

const checkIndex = () => {
  const listed = INDEX.sections.flatMap(({ slugs }) => slugs);
  const tabIds = [...INDEX.sections, NOVELS_TAB, ABOUT_TAB].map(({ id }) => id);
  const files = readdirSync(ARTICLES_DIR)
    .filter(fileName => fileName.endsWith('.md'))
    .map(fileName => path.basename(fileName, '.md'));

  const problems = [
    ...files
      .filter(slug => tabIds.includes(slug))
      .map(slug => `"${slug}" is a tab, so no article can use it as slug`),
    ...files
      .filter(slug => !listed.includes(slug))
      .map(slug => `"${slug}" is not listed`),
    ...findRepeated(listed).map(slug => `"${slug}" is listed more than once`),
    ...listed
      .filter(slug => !files.includes(slug))
      .map(slug => `"${slug}" has no file in content/articles`),
    ...findRepeated(INDEX.tags.map(({ slug }) => slug)).map(
      slug => `tag slug "${slug}" is used more than once`
    ),
    ...findRepeated(INDEX.tags.map(({ name }) => name)).map(
      name => `tag name "${name}" is used more than once`
    ),
  ];
  if (problems.length > 0)
    throw new Error(`articles-index.json: ${problems.join(', ')}`);
};

const checkRelated = (articles: Article[]) => {
  const problems = articles.flatMap(({ slug, related }) => [
    ...related
      .filter(entry => entry === slug)
      .map(entry => `${slug}.md: related "${entry}" is the article itself`),
    ...related
      .filter(entry => !articles.some(article => article.slug === entry))
      .map(entry => `${slug}.md: related "${entry}" has no article`),
  ]);
  if (problems.length > 0) throw new Error(problems.join(', '));
};

export const getArticleTags = (articles: Article[]) =>
  INDEX.tags.filter(tag => articles.some(({ tags }) => tags.includes(tag)));

export const getArticleSections = (): ArticleSection[] => {
  checkIndex();

  const sections = INDEX.sections.map(({ slugs, ...section }) => ({
    ...section,
    articles: slugs
      .map(getArticle)
      .sort((a, b) => b.date.localeCompare(a.date)),
  }));

  const all = sections.flatMap(({ articles }) => articles);
  checkRelated(all);

  const used = getArticleTags(all);
  const unused = INDEX.tags.filter(tag => !used.includes(tag));
  if (unused.length > 0)
    throw new Error(
      `articles-index.json: ${unused.map(({ name }) => `tag "${name}" has no articles`).join(', ')}`
    );

  return sections;
};

export const getArticleTabs = (): ArticleTab[] => [
  ...getArticleSections().map(({ id, title, articles }) => ({
    id,
    title,
    tags: getArticleTags(articles),
  })),
  NOVELS_TAB,
  ABOUT_TAB,
];

export const getArticles = () =>
  getArticleSections().flatMap(({ articles }) => articles);

export const getRelatedArticles = (slug: string) => {
  const articles = getArticles();
  const listed = articles.find(article => article.slug === slug)?.related ?? [];

  return articles
    .filter(
      article => listed.includes(article.slug) || article.related.includes(slug)
    )
    .sort(
      (a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug)
    );
};

export const getArticlesIntro = () =>
  readFileSync(path.join(CONTENT_DIR, 'articles-intro.md'), 'utf8');
