import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import { VFile } from 'vfile';
import { matter } from 'vfile-matter';

const CONTENT_DIR = path.join(process.cwd(), 'content');
const ARTICLES_DIR = path.join(CONTENT_DIR, 'articles');

const ARTICLE_CATEGORIES = [
  'bath-thinking',
  'books',
  'common',
  'css',
  'experience',
  'interview',
  'memory',
  'murmur',
  'openSource',
  'seo',
] as const;

export type ArticleCategory = (typeof ARTICLE_CATEGORIES)[number];

export interface Article {
  slug: string;
  title: string;
  description: string;
  date: string;
  category: ArticleCategory;
  tags: string[];
  content: string;
}

export interface ArticleGroup {
  category: ArticleCategory;
  articles: Article[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isCalendarDate = (value: string) => {
  const date = new Date(value);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
};

const parseFrontmatter = (
  fileName: string,
  data: unknown
): Omit<Article, 'slug' | 'content'> => {
  const fields = isRecord(data) ? data : {};

  const fail = (field: string, expected: string): never => {
    throw new Error(
      `${fileName}: "${field}" must be ${expected}, got ${JSON.stringify(fields[field])}`
    );
  };

  const readText = (field: string) => {
    const value = fields[field];
    return typeof value === 'string' && value.trim()
      ? value
      : fail(field, 'a non-empty string');
  };

  const readDate = (field: string) => {
    const value = fields[field];
    return typeof value === 'string' && isCalendarDate(value)
      ? value
      : fail(field, 'a real day as a YYYY-MM-DD string');
  };

  const readCategory = (field: string) =>
    ARTICLE_CATEGORIES.find(category => category === fields[field]) ??
    fail(field, `one of ${ARTICLE_CATEGORIES.join(', ')}`);

  const readTags = (field: string) => {
    const value = fields[field];
    return Array.isArray(value) && value.every(tag => typeof tag === 'string')
      ? value
      : fail(field, 'an array of strings');
  };

  return {
    title: readText('title'),
    description: readText('description'),
    date: readDate('date'),
    category: readCategory('category'),
    tags: readTags('tags'),
  };
};

export const getArticle = (slug: string): Article => {
  const fileName = `${slug}.md`;
  const file = new VFile(readFileSync(path.join(ARTICLES_DIR, fileName)));

  try {
    matter(file, { strip: true });
  } catch (cause) {
    throw new Error(`${fileName}: invalid YAML frontmatter: ${cause}`, {
      cause,
    });
  }

  return {
    slug,
    ...parseFrontmatter(fileName, file.data['matter']),
    content: String(file),
  };
};

const compareText = (a: string, b: string) => {
  if (a === b) return 0;
  return a < b ? -1 : 1;
};

export const getArticleGroups = (): ArticleGroup[] => {
  const articles = readdirSync(ARTICLES_DIR)
    .filter(fileName => fileName.endsWith('.md'))
    .map(fileName => getArticle(path.basename(fileName, '.md')))
    .sort((a, b) => compareText(b.date, a.date) || compareText(a.slug, b.slug));

  return ARTICLE_CATEGORIES.map(category => ({
    category,
    articles: articles.filter(article => article.category === category),
  })).filter(group => group.articles.length > 0);
};

export const getArticlesIntro = () =>
  readFileSync(path.join(CONTENT_DIR, 'articles-intro.md'), 'utf8');
