import { readdirSync } from 'node:fs';
import path from 'node:path';

import type { ChapterLabel } from '@/lib/chapters';

import { CONTENT_DIR, readMarkdown } from '@/lib/frontmatter';

const NOVELS_DIR = path.join(CONTENT_DIR, 'novels');
const BOOK_SLUGS = ['dead-owe-nothing', 'jade-roots'];
const IMPORT_RECORD = 'source.json';

export const NOVELS_SECTION = {
  id: 'novels',
  title: 'AI 小說',
  path: '/articles/novels',
};

export interface NovelChapter extends ChapterLabel {
  date: string;
  content: string;
}

export interface Novel {
  slug: string;
  path: string;
  title: string;
  description: string;
  intro: string;
  chapters: NovelChapter[];
}

const getChapters = (slug: string): NovelChapter[] => {
  const files = readdirSync(path.join(NOVELS_DIR, slug))
    .filter(fileName => fileName !== 'index.md')
    .sort();
  if (files.length === 0) throw new Error(`novels/${slug}: has no chapters`);

  return files.map((fileName, index) => {
    const number = index + 1;
    const expected = `${String(number).padStart(3, '0')}.md`;
    if (fileName !== expected)
      throw new Error(
        `novels/${slug}: expected ${expected}, got "${fileName}"`
      );

    const file = readMarkdown(NOVELS_DIR, `${slug}/${fileName}`);
    return {
      number,
      title: file.readText('title'),
      date: file.readDate('date'),
      content: file.content,
    };
  });
};

export const getNovel = (slug: string): Novel => {
  const file = readMarkdown(NOVELS_DIR, `${slug}/index.md`);
  return {
    slug,
    path: `${NOVELS_SECTION.path}/${slug}`,
    title: file.readText('title'),
    description: file.readText('description'),
    intro: file.content,
    chapters: getChapters(slug),
  };
};

export const getNovels = () => {
  const unlisted = readdirSync(NOVELS_DIR).filter(
    name => name !== IMPORT_RECORD && !BOOK_SLUGS.includes(name)
  );
  if (unlisted.length > 0)
    throw new Error(
      `content/novels: ${unlisted.join(', ')} is not in BOOK_SLUGS of lib/novels.ts`
    );
  return BOOK_SLUGS.map(getNovel);
};
