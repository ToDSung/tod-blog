import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, parse, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { Marked } from 'marked';
import { parse as parseHtml } from 'node-html-parser';
import { matter } from 'vfile-matter';

const OUT = resolve(process.argv[2] ?? join(import.meta.dirname, '../out'));
const CONTENT = resolve(
  process.argv[3] ?? join(import.meta.dirname, '../content')
);
const SITE = 'https://tod-blog.vercel.app';

// see specs/articles-migration/spec.md §7
const FORBIDDEN_HOSTS = [
  'i.imgur.com',
  'tod-blog-docusaurus.vercel.app',
  'tod-blog-wlunareve.vercel.app',
];

const NOVELS = { id: 'novels', title: 'AI 小說' };
const BOOKS = ['dead-owe-nothing', 'jade-roots'];
const ABOUT = { id: 'about', title: '關於' };
const LIST_PATH = '/articles/reflections';

const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');

const failures = [];
const fail = (file, message) => failures.push(`${file}: ${message}`);

const readMarkdown = (...path) => {
  const text = readFileSync(join(CONTENT, ...path), 'utf8');
  const file = { data: {}, toString: () => text };
  matter(file, { strip: true });
  return { body: file.value, ...file.data.matter };
};

const readArticle = name => ({
  slug: parse(name).name,
  ...readMarkdown('articles', name),
});

const readBook = name => {
  const slug = `${NOVELS.id}/${name}`;
  const book = { slug, ...readMarkdown('novels', name, 'index.md') };
  const chapters = readdirSync(join(CONTENT, 'novels', name))
    .filter(file => file !== 'index.md')
    .map(file => {
      const number = Number(parse(file).name);
      const chapter = readMarkdown('novels', name, file);
      const heading = `第 ${number} 章：${chapter.title}`;
      return {
        ...chapter,
        slug: `${slug}/${number}`,
        number,
        heading,
        title: `${heading}｜${book.title}`,
        description: `《${book.title}》${heading}`,
      };
    })
    .sort((a, b) => a.number - b.number);
  return { ...book, chapters };
};

// The renderer drops raw HTML, so its source becomes text the page must contain.
const markdown = new Marked({
  renderer: {
    html: ({ text }) =>
      text
        .replace(/<!--.*?-->/gs, '')
        .replaceAll('&', '&amp;')
        .replaceAll('<', '&lt;'),
  },
});

// Highlighted code holds elements, which the default for pre would keep as text.
const parseFragment = html =>
  parseHtml(html, { blockTextElements: { script: true, style: true } });

const parsePage = html => {
  const page = parseFragment(html);
  page.querySelectorAll('script, [hidden]').forEach(node => node.remove());
  return page;
};

const readCode = root =>
  root
    .querySelectorAll('pre')
    .map(node => node.text.replace(/\n$/, '').split('\n'));

const checkContent = (file, page, source) => {
  const bodies = page.querySelectorAll('[data-slot="markdown-renderer"]');
  if (bodies.length !== 1)
    return fail(file, `has ${bodies.length} MarkdownRenderer, expected 1`);

  const [body] = bodies;
  body
    .querySelectorAll(
      '[data-slot="code-block-header"], a[aria-label^="Direct link to "]'
    )
    .forEach(node => node.remove());

  const expected = source.text.replace(/\s/g, '');
  const actual = body.text.replace(/\s/g, '');
  if (actual !== expected) {
    let at = 0;
    while (at < expected.length && expected[at] === actual[at]) at++;
    const excerpt = text => text.slice(Math.max(0, at - 10), at + 40);
    fail(
      file,
      `text differs, expected "${excerpt(expected)}", got "${excerpt(actual)}"`
    );
  }

  const actualCode = readCode(body);
  for (const [index, lines] of readCode(source).entries()) {
    const at = lines.findIndex(
      (line, number) => line !== actualCode[index]?.[number]
    );
    if (at !== -1)
      fail(
        file,
        `code block ${index + 1} line ${at + 1} is missing: ${lines[at]}`
      );
  }
};

const checkSingleH1 = (file, page) => {
  const headings = page.querySelectorAll('h1');
  if (headings.length !== 1)
    fail(file, `has ${headings.length} h1, expected 1`);
  return headings[0]?.text.trim();
};

const readIndex = articles => {
  const file = 'articles-index.json';
  const { sections, tags } = JSON.parse(
    readFileSync(join(CONTENT, file), 'utf8')
  );
  const indexed = sections.flatMap(({ slugs }) => slugs);
  for (const { slug, tags: names } of articles) {
    if (!indexed.includes(slug)) fail(file, `${slug} is not listed`);
    for (const name of names)
      if (!tags.some(tag => tag.name === name))
        fail(file, `tag ${name} of ${slug} is not in the tag table`);
  }
  return sections.map(({ id, title, slugs }) => {
    const own = slugs
      .map(slug => {
        const article = articles.find(entry => entry.slug === slug);
        return { slug, date: article?.date ?? '', names: article?.tags ?? [] };
      })
      .sort((a, b) => b.date.localeCompare(a.date));
    const used = own.flatMap(({ names }) => names);
    const linkTo = tag => `/articles/${id}?tag=${tag?.slug}`;
    return {
      id,
      title,
      articles: own.map(({ slug, names }) => ({
        slug,
        tagLinks: names.map(name =>
          linkTo(tags.find(tag => tag.name === name))
        ),
      })),
      filters: [
        { href: `/articles/${id}`, text: `全部${own.length}` },
        ...tags
          .filter(({ name }) => used.includes(name))
          .map(tag => ({
            href: linkTo(tag),
            text: `${tag.name}${used.filter(name => name === tag.name).length}`,
          })),
      ],
    };
  });
};

const checkFiles = (articles, sections, books) => {
  if (articles.length === 0) fail('content/articles', 'has no articles');
  for (const { slug, chapters } of books)
    if (chapters.length === 0) fail(`content/${slug}`, 'has no chapters');
  if (existsSync(join(OUT, 'articles.html')))
    fail('out/articles.html', 'unexpected');

  const folder = join(OUT, 'articles');
  const pages = existsSync(folder)
    ? readdirSync(folder, { recursive: true })
        .filter(name => name.endsWith('.html'))
        .map(name => name.replaceAll('\\', '/'))
    : [];
  const expected = [
    ...articles.map(({ slug }) => slug),
    ...sections.map(({ id }) => id),
    NOVELS.id,
    ...books.flatMap(({ slug, chapters }) => [
      slug,
      ...chapters.map(chapter => chapter.slug),
    ]),
    ABOUT.id,
  ].map(name => `${name}.html`);
  for (const name of expected)
    if (!pages.includes(name)) fail(`out/articles/${name}`, 'missing');
  for (const name of pages)
    if (!expected.includes(name)) fail(`out/articles/${name}`, 'unexpected');
  const isBuilt = name => pages.includes(`${name}.html`);
  return {
    articles: articles.filter(({ slug }) => isBuilt(slug)),
    sections: sections.filter(({ id }) => isBuilt(id)),
    hasNovels: isBuilt(NOVELS.id),
    books: books.filter(({ slug }) => isBuilt(slug)),
    chapters: books.flatMap(book =>
      book.chapters
        .filter(({ slug }) => isBuilt(slug))
        .map(chapter => ({ book, chapter }))
    ),
    hasAbout: isBuilt(ABOUT.id),
  };
};

const checkLinks = (file, links, expected) => {
  const actual = links.map(link => link.getAttribute('href'));
  const length = Math.max(actual.length, expected.length);
  for (let at = 0; at < length; at++)
    if (actual[at] !== expected[at])
      return fail(
        file,
        `link ${at + 1} is ${actual[at]}, expected ${expected[at]}`
      );
};

const checkNavbar = (file, page) => {
  const links = page
    .querySelectorAll('#app > nav a')
    .filter(link =>
      [link.text.trim(), link.getAttribute('aria-label')].includes('文章清單')
    );
  // The wide layout shows a text link and the narrow one an icon link.
  checkLinks(file, links, [LIST_PATH, LIST_PATH]);
};

const checkRedirects = () => {
  const file = 'vercel.json';
  const path = join(import.meta.dirname, '../../..', file);
  if (!existsSync(path)) return fail(file, 'missing');

  const { redirects } = JSON.parse(readFileSync(path, 'utf8'));
  const expected = [
    { source: '/articles', destination: LIST_PATH, permanent: true },
  ];
  if (!isDeepStrictEqual(redirects, expected))
    fail(file, `redirects are ${JSON.stringify(redirects)}`);
};

const checkTabs = (file, page, tabs, currentId) => {
  const links = page.querySelectorAll('nav[aria-label="文章分頁"] a');
  checkLinks(
    file,
    links,
    tabs.map(({ id }) => `/articles/${id}`)
  );

  const titles = links.map(link => link.text.trim()).join();
  const expected = tabs.map(({ title }) => title).join();
  if (titles !== expected)
    fail(file, `tabs are "${titles}", expected "${expected}"`);

  const current = links
    .filter(link => link.getAttribute('aria-current') === 'page')
    .map(link => link.getAttribute('href'))
    .join();
  if (current !== `/articles/${currentId}`)
    fail(file, `current tab is "${current}", expected /articles/${currentId}`);
};

const readPage = slug => {
  const file = `out/articles/${slug}.html`;
  const html = readFileSync(join(OUT, `articles/${slug}.html`), 'utf8');
  return { file, html, page: parsePage(html) };
};

const checkHeading = (file, page, expected) => {
  const heading = checkSingleH1(file, page);
  if (heading !== expected)
    fail(file, `h1 is "${heading}", expected "${expected}"`);
};

const checkCanonical = (file, page, slug) => {
  const canonical = page
    .querySelectorAll('link[rel="canonical"]')
    .map(node => node.getAttribute('href'));
  if (canonical.join() !== `${SITE}/articles/${slug}`)
    fail(file, `canonical is ${JSON.stringify(canonical)}`);
};

const checkListHead = (file, page, { id, title }, tabs) => {
  checkHeading(file, page, title);
  checkCanonical(file, page, id);
  checkNavbar(file, page);
  checkTabs(file, page, tabs, id);
};

const checkAbout = tabs => {
  const { file, page } = readPage(ABOUT.id);
  checkListHead(file, page, ABOUT, tabs);

  const intro = readFileSync(join(CONTENT, 'articles-intro.md'), 'utf8');
  checkContent(file, page, parseFragment(markdown.parse(intro)));
};

const checkSection = ({ id, title, articles, filters }, tabs) => {
  const { file, page } = readPage(id);
  checkListHead(file, page, { id, title }, tabs);

  const filterLinks = page.querySelectorAll('nav[aria-label="標籤"] a');
  checkLinks(
    file,
    filterLinks,
    filters.map(({ href }) => href)
  );
  for (const [index, { text }] of filters.entries()) {
    const actual = filterLinks[index]?.text.trim();
    if (actual !== text)
      fail(file, `tag filter ${index + 1} is "${actual}", expected "${text}"`);
  }
  checkLinks(
    file,
    page.querySelectorAll('li:has(h2) a'),
    articles.flatMap(article => [
      `/articles/${article.slug}`,
      ...article.tagLinks,
    ])
  );
};

const checkMetadata = (file, page, { slug, title, description, date }) => {
  const url = `${SITE}/articles/${slug}`;
  const meta = name => [
    name,
    page
      .querySelectorAll(`meta[property="${name}"], meta[name="${name}"]`)
      .map(node => node.getAttribute('content')),
  ];
  const equals = expected => actual => actual === expected;
  const includesTitle = actual => actual.includes(title);

  const rules = [
    [
      'title',
      page.querySelectorAll('head title').map(node => node.text),
      includesTitle,
    ],
    [...meta('description'), equals(description)],
    [
      'canonical',
      page
        .querySelectorAll('link[rel="canonical"]')
        .map(node => node.getAttribute('href')),
      equals(url),
    ],
    [...meta('og:title'), includesTitle],
    [...meta('og:description'), equals(description)],
    [...meta('og:url'), equals(url)],
    [...meta('og:type'), equals('article')],
    [
      ...meta('article:published_time'),
      actual => new Date(actual).getTime() === new Date(date).getTime(),
    ],
  ];
  for (const [name, values, isValid] of rules)
    if (values.length !== 1 || !isValid(values[0]))
      fail(file, `metadata ${name} is ${JSON.stringify(values)}`);
};

const isPng = path => readFileSync(path).subarray(0, 8).equals(PNG_SIGNATURE);

const checkRelated = (file, page, { slug, related }, articles) => {
  const expected = articles
    .filter(
      article =>
        related.includes(article.slug) || article.related.includes(slug)
    )
    .sort(
      (a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug)
    )
    .map(article => `/articles/${article.slug}`);

  const navs = page.querySelectorAll('nav[aria-labelledby="related-articles"]');
  const count = expected.length > 0 ? 1 : 0;
  if (navs.length !== count)
    return fail(file, `has ${navs.length} related nav, expected ${count}`);
  checkLinks(
    file,
    navs.flatMap(nav => nav.querySelectorAll('a')),
    expected
  );
};

const checkBody = ({ file, html, page }, body) => {
  const ids = new Set(page.querySelectorAll('[id]').map(node => node.id));
  for (const link of page.querySelectorAll('[href^="#"]')) {
    const href = link.getAttribute('href');
    if (!ids.has(decodeURIComponent(href.slice(1))))
      fail(file, `no element has the id of ${href}`);
  }

  const sources = page
    .querySelectorAll('[src]')
    .map(node => decodeURI(node.getAttribute('src')));
  const source = parseFragment(markdown.parse(body));
  const referenced = source
    .querySelectorAll('img')
    .map(node => decodeURI(node.getAttribute('src')));
  for (const src of referenced)
    if (!sources.includes(src)) fail(file, `image not on the page: ${src}`);
  const local = sources.filter(src => src.startsWith('/article-images/'));
  for (const src of new Set([...referenced, ...local])) {
    if (!existsSync(join(OUT, src))) fail(file, `image not found: ${src}`);
    else if (src.endsWith('.png') && !isPng(join(OUT, src)))
      fail(file, `not a PNG file: ${src}`);
  }

  for (const host of FORBIDDEN_HOSTS)
    if (html.includes(host)) fail(file, `contains ${host}`);

  checkContent(file, page, source);

  page.querySelectorAll('pre').forEach(node => node.remove());
  const text = page.querySelector('[data-slot="markdown-renderer"]')?.text;
  const at = text?.indexOf('**') ?? -1;
  if (at !== -1)
    fail(
      file,
      `leftover ** near "${text.slice(Math.max(0, at - 20), at + 20)}"`
    );
};

const checkInfoLinks = (file, page, expected) => {
  checkLinks(file, page.querySelectorAll('article header a'), expected);
  checkLinks(
    file,
    page.querySelectorAll('aside a').filter(link => !link.closest('nav')),
    expected
  );
};

const checkArticle = (article, articles, sections) => {
  const built = readPage(article.slug);
  const { file, page } = built;
  checkHeading(file, page, article.title);
  checkNavbar(file, page);

  const section = sections.find(({ articles: own }) =>
    own.some(({ slug }) => slug === article.slug)
  );
  checkInfoLinks(file, page, [
    `/articles/${section?.id}`,
    ...(section?.articles.find(({ slug }) => slug === article.slug)?.tagLinks ??
      []),
  ]);
  checkRelated(file, page, article, articles);

  checkMetadata(file, page, article);
  checkBody(built, article.body);
};

const checkNovels = (tabs, books) => {
  const { file, page } = readPage(NOVELS.id);
  checkListHead(file, page, NOVELS, tabs);
  checkLinks(
    file,
    page.querySelectorAll('li:has(h2) a'),
    books.flatMap(({ slug }) => [`/articles/${slug}`, `/articles/${slug}/1`])
  );
};

const checkBook = book => {
  const built = readPage(book.slug);
  const { file, page } = built;
  const links = book.chapters.map(({ slug }) => `/articles/${slug}`);
  const list = page.querySelectorAll('section[aria-labelledby="chapters"] a');

  checkHeading(file, page, book.title);
  checkCanonical(file, page, book.slug);
  checkNavbar(file, page);
  checkInfoLinks(file, page, [`/articles/${NOVELS.id}`]);
  checkLinks(file, list, links);
  checkLinks(file, page.querySelectorAll('a[data-slot="button"]'), [
    links[0],
    links.at(-1),
  ]);
  for (const [index, { heading }] of book.chapters.entries())
    if (list[index]?.text !== heading)
      fail(file, `lists "${list[index]?.text}", expected "${heading}"`);
  checkBody(built, book.body);
};

const checkChapter = ({ book, chapter }) => {
  const built = readPage(chapter.slug);
  const { file, page } = built;
  const { chapters } = book;
  const index = chapters.indexOf(chapter);
  const neighbors = [
    ['prev', chapters[index - 1]],
    ['next', chapters[index + 1]],
  ].filter(([, neighbor]) => neighbor);

  checkHeading(file, page, chapter.heading);
  checkMetadata(file, page, chapter);
  checkNavbar(file, page);
  checkInfoLinks(file, page, [`/articles/${book.slug}`]);

  const navs = page.querySelectorAll('nav[aria-label$="章節導覽"]');
  if (navs.length !== 2)
    fail(file, `has ${navs.length} chapter navs, expected 2`);
  for (const nav of navs) {
    const links = nav.querySelectorAll('a');
    checkLinks(
      file,
      links,
      neighbors.map(([, { slug }]) => `/articles/${slug}`)
    );
    for (const [at, [rel, { heading }]] of neighbors.entries()) {
      const link = links[at];
      if (link?.getAttribute('rel') !== rel || !link.text.includes(heading))
        fail(file, `the ${rel} link is not "${heading}"`);
    }
    if (!nav.text.includes(`目錄 ${chapter.number}/${chapters.length}`))
      fail(file, 'a chapter nav has no position in the book');
  }
  checkBody(built, chapter.body);
};

const checkSitemap = (articles, tabs, books) => {
  const file = 'out/sitemap.xml';
  const path = join(OUT, 'sitemap.xml');
  if (!existsSync(path)) return fail(file, 'missing');

  const actual = [
    ...readFileSync(path, 'utf8').matchAll(/<loc>(.*?)<\/loc>/g),
  ].map(([, url]) => new URL(url).href);
  const expected = [
    `${SITE}/`,
    `${SITE}/cv`,
    ...tabs.map(({ id }) => `${SITE}/articles/${id}`),
    ...articles.map(({ slug }) => `${SITE}/articles/${slug}`),
    ...books
      .flatMap(book => [book, ...book.chapters])
      .map(({ slug }) => `${SITE}/articles/${slug}`),
  ];
  if (actual.length !== expected.length)
    fail(file, `has ${actual.length} URLs, expected ${expected.length}`);
  for (const url of expected)
    if (!actual.includes(url)) fail(file, `missing ${url}`);
  for (const url of actual)
    if (!expected.includes(url)) fail(file, `unexpected ${url}`);
};

const HTML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

const unescapeHtml = text =>
  text.replace(
    /&(?:#x([\da-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi,
    (_, hex, decimal, name) =>
      name
        ? HTML_ENTITIES[name.toLowerCase()]
        : String.fromCodePoint(hex ? parseInt(hex, 16) : Number(decimal))
  );

const unescapeJson = text =>
  text.replace(/\\(?:u([\da-f]{4})|(.))/gi, (_, hex, char) => {
    if (hex) return String.fromCharCode(parseInt(hex, 16));
    return { n: '\n', r: '\r', t: '\t' }[char] ?? char;
  });

const checkComments = articles => {
  const lines = articles.flatMap(({ slug, body }) =>
    [...body.matchAll(/<!--(.*?)-->/gs)]
      .flatMap(([, comment]) => comment.split('\n'))
      .map(line => ({ slug, line: line.trim() }))
      .filter(({ line }) => line)
  );
  const files = readdirSync(OUT, { recursive: true }).filter(name =>
    /\.(html|txt)$/.test(name)
  );
  for (const name of files) {
    const html = unescapeHtml(readFileSync(join(OUT, name), 'utf8'));
    // Inline RSC data in html is JSON inside a JS string, so it is escaped twice.
    const once = unescapeJson(html);
    const versions = [html, once, unescapeJson(once)];
    for (const { slug, line } of lines)
      if (versions.some(version => version.includes(line)))
        fail(
          `out/${name.replaceAll('\\', '/')}`,
          `contains a comment of ${slug}: ${line.slice(0, 30)}`
        );
  }
};

if (existsSync(OUT)) {
  const articles = readdirSync(join(CONTENT, 'articles')).map(readArticle);
  const sections = readIndex(articles);
  const books = BOOKS.map(readBook);
  const built = checkFiles(articles, sections, books);
  const tabs = [...sections, NOVELS, ABOUT];
  if (built.hasAbout) checkAbout(tabs);
  built.sections.forEach(section => checkSection(section, tabs));
  built.articles.forEach(article => checkArticle(article, articles, sections));
  if (built.hasNovels) checkNovels(tabs, books);
  built.books.forEach(checkBook);
  built.chapters.forEach(checkChapter);
  checkSitemap(articles, tabs, books);
  checkRedirects();
  checkComments([
    ...articles,
    ...books.flatMap(book => [book, ...book.chapters]),
  ]);
} else {
  fail(OUT, 'not found, run pnpm -F tod-blog build first');
}

if (failures.length > 0) {
  console.error(failures.join('\n'));
  process.exitCode = 1;
}
