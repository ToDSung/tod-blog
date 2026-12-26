import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const DEFAULT_REF = 'origin/main';
const NOVELS = join(import.meta.dirname, '../content/novels');
const RECORD = join(NOVELS, 'source.json');

const BOOKS = [
  { name: '亡者不欠帳', slug: 'dead-owe-nothing' },
  { name: '翡翠根脈', slug: 'jade-roots' },
];

const CHAPTER_PATH = /\/第(\d+)章-[^/]+\.md$/;
const CHAPTER_HEADING = /^# 第(\d+)章：(.+)\n/;
const SCENE_BREAK = /^(\* \* \*|---)$/;

const AUTHOR_MATERIAL = [
  /章節備註/,
  /LORD_SYNC/,
  /<!--/,
  /^ {0,3}#{1,6}([ \t]|$)/m,
  // A line of = or - right below text turns that text into a heading.
  /\S.*\n {0,3}(=+|-+)[ \t]*$/m,
  /\b((TX|CH)-\d{4}|B\d{4}|F\d{3})\b/,
];

const { values } = parseArgs({
  options: {
    force: { type: 'boolean', default: false },
    source: { type: 'string', default: 'D:/novel' },
    ref: { type: 'string', default: DEFAULT_REF },
  },
});

const failures = [];
const fail = (file, message) => failures.push(`${file}: ${message}`);
const exitOnFailure = () => {
  if (failures.length === 0) return;
  console.error(failures.join('\n'));
  process.exit(1);
};

const git = (...args) =>
  execFileSync(
    'git',
    ['-C', values.source, '-c', 'core.quotepath=false', ...args],
    { encoding: 'utf8' }
  );

const quote = text => `'${text.replaceAll("'", "''")}'`;

const readDate = file => {
  // The sv-SE locale formats a local date as YYYY-MM-DD.
  if (!existsSync(file)) return new Date().toLocaleDateString('sv-SE');
  const date = /^date: '(.+)'$/m.exec(readFileSync(file, 'utf8'))?.[1];
  if (!date) fail(file, 'has no date');
  return date;
};

const addHardBreaks = text =>
  text
    .split('\n')
    .map((line, index, lines) => {
      const next = lines[index + 1];
      const isJoined = /[^ \t]/.test(line) && /[^ \t]/.test(next ?? '');
      return isJoined && !SCENE_BREAK.test(line) && !SCENE_BREAK.test(next)
        ? `${line}\\`
        : line;
    })
    .join('\n');

const buildChapter = (book, number, path) => {
  const source = git('show', `${values.ref}:${path}`);
  const heading = CHAPTER_HEADING.exec(source);
  if (Number(heading?.[1]) !== number)
    return fail(path, `the H1 is not chapter ${number}`);

  const text = source.slice(heading[0].length).replace(/^\n+|\n+$/g, '');
  if (!text) fail(path, 'has no text');
  for (const pattern of AUTHOR_MATERIAL) {
    const found = pattern.exec(text);
    if (found) fail(path, `contains author material: ${found[0].trim()}`);
  }

  const file = join(NOVELS, book.slug, `${String(number).padStart(3, '0')}.md`);
  const content = `---
title: ${quote(heading[2].trim())}
date: ${quote(readDate(file))}
---

${addHardBreaks(text)}
`;
  return { number, file, content };
};

const buildBook = book => {
  const folder = `novels/${book.name}/reader`;
  const hash = git('ls-tree', '--object-only', values.ref, '--', folder).trim();
  if (!hash) return fail(folder, 'not found');
  if (hash === record[book.slug] && !values.force)
    return { ...book, hash, chapters: [] };

  const target = join(NOVELS, book.slug);
  const intro = join(target, 'index.md');
  if (!existsSync(intro))
    return fail(intro, 'not found, write the intro first');

  const paths = git(
    'ls-tree',
    '-r',
    '--name-only',
    values.ref,
    '--',
    `${folder}/`
  )
    .split('\n')
    .filter(path => CHAPTER_PATH.test(path));
  const numbers = paths.map(path => Number(CHAPTER_PATH.exec(path)[1]));
  if (numbers.length === 0) return fail(folder, 'has no chapters');
  const last = Math.max(...numbers);

  const later = readdirSync(target).filter(
    name => Number(/^(\d+)\.md$/.exec(name)?.[1]) > last
  );
  if (later.length > 0)
    fail(target, `has chapters the source no longer has: ${later.join(', ')}`);

  const chapters = Array.from({ length: last }, (_, index) => {
    const number = index + 1;
    const matches = paths.filter((_, at) => numbers[at] === number);
    if (matches.length !== 1)
      return fail(
        folder,
        `has ${matches.length} files for chapter ${number}, expected 1`
      );
    return buildChapter(book, number, matches[0]);
  });
  return { ...book, hash, chapters };
};

const describe = ({ chapters }) => {
  if (chapters.length === 0) return 'up to date';
  const added = chapters.filter(({ file }) => !existsSync(file));
  const changed = chapters.filter(
    ({ file, content }) =>
      existsSync(file) && readFileSync(file, 'utf8') !== content
  );
  const list = [
    ['added', added],
    ['changed', changed],
  ]
    .filter(([, entries]) => entries.length > 0)
    .map(
      ([verb, entries]) =>
        `${verb} ${entries.map(({ number }) => number).join(', ')}`
    );
  return list.join('; ') || 'imported, no chapter changed';
};

if (values.ref === DEFAULT_REF) git('fetch', '--quiet', 'origin');

const record = existsSync(RECORD)
  ? JSON.parse(readFileSync(RECORD, 'utf8'))
  : {};
const books = BOOKS.map(buildBook);
exitOnFailure();

for (const book of books) console.log(`${book.name}: ${describe(book)}`);

for (const { file, content } of books.flatMap(({ chapters }) => chapters))
  writeFileSync(file, content);
// Written last, so a run that stops halfway imports the book again.
const hashes = Object.fromEntries(books.map(({ slug, hash }) => [slug, hash]));
writeFileSync(RECORD, `${JSON.stringify(hashes, null, 2)}\n`);
