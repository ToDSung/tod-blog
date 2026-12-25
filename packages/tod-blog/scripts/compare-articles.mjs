import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const SOURCE = join(import.meta.dirname, '../../articles');
const CONTENT = join(import.meta.dirname, '../content');

// see specs/articles-migration/spec.md §3
const ARTICLES = [
  ['blog/experience/talk-to-myself.md', 'talk-to-myself', '2023-08-09', {}],
  [
    'blog/experience/three-years.md',
    'three-years',
    '2022-08-21',
    { C2: 1, C6: 1, C8: 1 },
  ],
  [
    'blog/experience/workspace-and-interpersonal.md',
    'workspace-and-interpersonal',
    '2023-05-05',
    {},
  ],
  ['blog/memory/mother.md', 'mother', '2023-10-09', {}],
  ['blog/murmur/2023-result.md', '2023-result', '2023-10-22', {}],
  ['blog/experience/back-to-work.md', 'back-to-work', '2024-10-23', {}],
  [
    'blog/experience/career-shift-2026.md',
    'career-shift-2026',
    '2026-02-01',
    {},
  ],
  ['blog/murmur/2024-result.md', '2024-result', '2025-02-03', {}],
  ['blog/murmur/ai-anxiety-2026.md', 'ai-anxiety-2026', '2026-01-25', {}],
  [
    'blog/murmur/fourth-starter-and-haters.md',
    'fourth-starter-and-haters',
    '2026-03-08',
    {},
  ],
  ['blog/murmur/people-who-left.md', 'people-who-left', '2025-08-03', {}],
  ['blog/murmur/second-adulthood.md', 'second-adulthood', '2025-01-23', {}],
  [
    'blog/murmur/thirty-not-yet-established.md',
    'thirty-not-yet-established',
    '2025-08-31',
    {},
  ],
  [
    'blog/murmur/thoughts-on-championship.md',
    'thoughts-on-championship',
    '2025-11-16',
    {},
  ],
  ['blog/murmur/untitled-20260301.md', 'untitled-20260301', '2026-03-01', {}],
  ['blog/murmur/want-or-need.md', 'want-or-need', '2024-03-15', {}],
  ['blog/murmur/who-am-i-in-ai-era.md', 'who-am-i-in-ai-era', '2026-04-05', {}],
  [
    'docs/bath-thinking/001-what-is-purpose-in-my-life.md',
    '001-what-is-purpose-in-my-life',
    '2022-03-27',
    {},
  ],
  [
    'docs/bath-thinking/002-plz-stop-tasking-salary.md',
    '002-plz-stop-tasking-salary',
    '2022-09-12',
    {},
  ],
  [
    'docs/bath-thinking/003-do-not-eager-to-do-something.md',
    '003-do-not-eager-to-do-something',
    '2023-02-11',
    {},
  ],
  [
    'docs/bath-thinking/004-avoid-complain.md',
    '004-avoid-complain',
    '2023-03-05',
    {},
  ],
  [
    'docs/bath-thinking/005-age-and-ability.md',
    '005-age-and-ability',
    '2023-03-13',
    {},
  ],
  [
    'docs/bath-thinking/006-what-is-the-target.md',
    '006-what-is-the-target',
    '2024-05-08',
    {},
  ],
  ['docs/books/adeler-in-life.md', 'adeler-in-life', '2025-02-17', { C2: 1 }],
  [
    'docs/books/the-season-of-blooming-youth.md',
    'the-season-of-blooming-youth',
    '2025-03-23',
    { C2: 1 },
  ],
  [
    'docs/books/there-is-a-kind-of-work-called-life.md',
    'there-is-a-kind-of-work-called-life',
    '2023-09-04',
    { C2: 1, C4: 1 },
  ],
  ['docs/common/mental-model.md', 'mental-model', '2024-06-30', { C2: 1 }],
  ['docs/common/scrum.md', 'scrum', '2024-09-30', { C2: 1 }],
  [
    'docs/common/web-developer-roadmap-2020.md',
    'web-developer-roadmap-2020',
    '2021-01-01',
    { C2: 1, C7: 29, C9: 2 },
  ],
  [
    'docs/css/30-css-best-practice.md',
    'css-best-practice',
    '2022-01-13',
    { C2: 1 },
  ],
  [
    'docs/css/css-guildline-and-stylelint.md',
    'css-guildline-and-stylelint',
    '2022-01-13',
    { C2: 1, C3: 27, C5: 19 },
  ],
  [
    'docs/css/css-in-js-through-analysis.md',
    'css-in-js-through-analysis',
    '2022-01-13',
    { C2: 1, C7: 1 },
  ],
  [
    'docs/experience/component-development.md',
    'component-development',
    '2024-01-31',
    { C2: 1 },
  ],
  ['docs/experience/code-review.md', 'code-review', '2024-01-31', {}],
  [
    'docs/interview/interview-2022.md',
    'interview-2022',
    '2022-08-28',
    { C2: 1, C6: 1, C8: 1 },
  ],
  ['docs/interview/interview-2024.md', 'interview-2024', '2024-09-24', {}],
  [
    'docs/openSource/dayjs-01.md',
    'dayjs-01',
    '2022-01-13',
    { C2: 1, C4: 5, C7: 4 },
  ],
  [
    'docs/openSource/lodash-IsEmpty.md',
    'lodash-IsEmpty',
    '2022-05-24',
    { C2: 1, C4: 2 },
  ],
  [
    'docs/seo/google-console.md',
    'google-console',
    '2022-04-29',
    { C2: 1, C7: 7, C8: 1 },
  ],
  ['docs/seo/seo-basic.md', 'seo-basic', '2022-01-13', { C2: 1, C9: 1 }],
];

const TOTALS = {
  C1: 40,
  C2: 16,
  C3: 27,
  C4: 8,
  C5: 19,
  C6: 2,
  C7: 41,
  C8: 3,
  C9: 3,
};

const LINE_EDITS = {
  'css-guildline-and-stylelint:81': [
    'C5',
    '(#oocss-and-bem)',
    '(#oocss-和-bem)',
  ],
  'three-years:21': [
    'C8',
    '(/interview/interview-2022)',
    '(/articles/interview-2022)',
  ],
  'interview-2022:15': [
    'C8',
    '(/blog/experience/three-years)',
    '(/articles/three-years)',
  ],
  'google-console:13': [
    'C8',
    '(https://tod-blog-wlunareve.vercel.app/posts/common/seo_basic)',
    '(/articles/seo-basic)',
  ],
  'web-developer-roadmap-2020:28': [
    'C9',
    '語意化版本：https://semver.org/lang/zh-TW/，',
    '語意化版本：<https://semver.org/lang/zh-TW/>，',
  ],
  'web-developer-roadmap-2020:128': [
    'C9',
    '樣板字面值 Template literals `\\${}``',
    '樣板字面值 Template literals `` `${}` ``',
  ],
  'seo-basic:45': ['C9', '```htmlembedded=', '```html'],
};

const DESCRIPTIONS = {
  'code-review': '先了解 spec，確認需求以及改動的目的',
  'who-am-i-in-ai-era':
    '其實我是誰的這個議題，早在 AI 時代抵達前，就已經搶先進入我的生命',
};

const failures = [];

const splitFrontmatter = (text, file) => {
  const match = /^---\n(.*?)\n---\n(.*)$/s.exec(text);
  if (!match) throw new Error(`${file}: frontmatter not found`);
  return {
    frontmatter: match[1],
    body: match[2],
    bodyLine: match[1].split('\n').length + 3,
  };
};

const describe = body => {
  const paragraph = body
    .replace(/<!--.*?-->/gs, '')
    .split(/\n\s*\n/)
    .map(block => block.trim())
    .find(
      block =>
        block &&
        !/^(#|!\[|>|[-*+] |\d+[.)] |```|<)/.test(block) &&
        !/^(\d{4}\/\d{1,2}\/\d{1,2}|\d{1,2}\/\d{1,2}\/\d{4})$/.test(block)
    );
  const plain = paragraph
    .replace(/<\/?[a-z][^>]*>/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|`/g, '')
    .replaceAll('\n', ' ');
  return [...plain].slice(0, 120).join('');
};

const quote = value => `'${value.replaceAll("'", "''")}'`;

const expectedFrontmatter = (slug, date, source) => {
  const title = /^title: '(.*)'$/m.exec(source.frontmatter)[1].trim();
  return [
    `title: ${quote(title)}`,
    `description: ${quote(DESCRIPTIONS[slug] ?? describe(source.body))}`,
    `date: '${date}'`,
  ];
};

const editLine = (line, slug, lineNumber, isHeading) => {
  const codes = [];
  let edited = line;
  const replace = (code, pattern, replacement) => {
    edited = edited.replace(pattern, (...match) => {
      codes.push(code);
      return replacement(...match);
    });
  };

  if (slug === 'css-guildline-and-stylelint' && lineNumber >= 19 && isHeading)
    replace('C3', /^#/, () => '##');
  replace('C4', /<b>(.*?)<\/b>/g, (_, text) => `**${text}**`);
  replace(
    'C7',
    /https:\/\/i\.imgur\.com\/([^)]+)/g,
    (_, name) => `/article-images/${slug}/${name}`
  );
  const [code, before, after] = LINE_EDITS[`${slug}:${lineNumber}`] ?? [];
  if (code) replace(code, before, () => after);

  return { codes, edited };
};

const compareBody = (slug, source, migratedBody) => {
  const counts = {};
  const count = code => (counts[code] = (counts[code] ?? 0) + 1);
  const migrated = migratedBody.split('\n');
  let next = 0;
  let inFence = false;
  let seenH1 = false;

  for (const [index, line] of source.body.split('\n').entries()) {
    const lineNumber = source.bodyLine + index;
    if (/^\s*```/.test(line)) inFence = !inFence;
    const isHeading = !inFence && /^#{1,6} /.test(line);
    const isFirstH1 = isHeading && !seenH1 && line.startsWith('# ');
    seenH1 ||= isFirstH1;

    if (line === migrated[next]) {
      next++;
      continue;
    }

    const { codes, edited } = editLine(line, slug, lineNumber, isHeading);
    if (codes.length > 0 && edited === migrated[next]) {
      codes.forEach(count);
      next++;
    } else if (isFirstH1) {
      count('C2');
    } else if (/^<a name="[^"]*"><\/a>$/.test(line)) {
      count('C5');
    } else if (line === '<!--truncate-->') {
      count('C6');
    } else {
      failures.push(
        `${slug}: unclassified difference at source line ${lineNumber}\n  - ${line}\n  + ${migrated[next]}`
      );
      return counts;
    }
  }

  if (next !== migrated.length)
    failures.push(`${slug}: extra text at the end\n  + ${migrated[next]}`);
  return counts;
};

const compareFileList = (label, actual, expected) => {
  for (const name of new Set([...actual, ...expected])) {
    if (!expected.includes(name))
      failures.push(`${label}: unexpected file ${name}`);
    if (!actual.includes(name)) failures.push(`${label}: missing file ${name}`);
  }
};

const sourceFiles = ['blog', 'docs'].flatMap(folder =>
  readdirSync(join(SOURCE, folder), { recursive: true })
    .filter(name => /\.mdx?$/.test(name))
    .map(name => `${folder}/${name.replaceAll('\\', '/')}`)
);
const contentFiles = readdirSync(join(CONTENT, 'articles'));
compareFileList('packages/articles', sourceFiles, [
  'docs/README.md',
  ...ARTICLES.map(([file]) => file),
]);
compareFileList(
  'content/articles',
  contentFiles,
  ARTICLES.map(([, slug]) => `${slug}.md`)
);

const totals = Object.fromEntries(Object.keys(TOTALS).map(code => [code, 0]));

for (const [file, slug, date, expectedCounts] of ARTICLES) {
  if (!sourceFiles.includes(file) || !contentFiles.includes(`${slug}.md`))
    continue;

  const source = splitFrontmatter(
    readFileSync(join(SOURCE, file), 'utf8'),
    file
  );
  const migrated = splitFrontmatter(
    readFileSync(join(CONTENT, 'articles', `${slug}.md`), 'utf8'),
    slug
  );

  const expected = expectedFrontmatter(slug, date, source);
  const frontmatter = migrated.frontmatter.replace(/\ntags: \[[^\]]*\]$/, '');
  if (frontmatter === expected.join('\n')) {
    totals.C1++;
  } else {
    const actual = frontmatter.split('\n');
    const at = expected.findIndex((line, index) => line !== actual[index]);
    failures.push(
      at === -1
        ? `${slug}: extra frontmatter\n  + ${actual[expected.length]}`
        : `${slug}: frontmatter\n  expected ${expected[at]}\n  actual   ${actual[at]}`
    );
  }

  const counts = compareBody(slug, source, migrated.body);
  for (const code of Object.keys(TOTALS).slice(1)) {
    const actual = counts[code] ?? 0;
    totals[code] += actual;
    if (actual !== (expectedCounts[code] ?? 0))
      failures.push(
        `${slug}: ${code} is ${actual}, expected ${expectedCounts[code] ?? 0}`
      );
  }
}

const readme = readFileSync(join(SOURCE, 'docs/README.md'), 'utf8');
const intro = readFileSync(join(CONTENT, 'articles-intro.md'), 'utf8');
if (intro !== splitFrontmatter(readme, 'docs/README.md').body)
  failures.push('articles-intro.md: differs from the body of docs/README.md');

for (const [code, expected] of Object.entries(TOTALS)) {
  console.log(`${code} ${totals[code]}`);
  if (totals[code] !== expected)
    failures.push(`${code}: total is ${totals[code]}, expected ${expected}`);
}

if (failures.length > 0) {
  console.error(failures.join('\n'));
  process.exitCode = 1;
}
