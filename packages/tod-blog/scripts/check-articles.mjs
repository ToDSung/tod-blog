import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, parse, resolve } from 'node:path';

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

const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');

const failures = [];
const fail = (file, message) => failures.push(`${file}: ${message}`);

const readArticle = name => {
  const text = readFileSync(join(CONTENT, 'articles', name), 'utf8');
  const file = { data: {}, toString: () => text };
  matter(file, { strip: true });
  return { slug: parse(name).name, body: file.value, ...file.data.matter };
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
      tagLinks: tags.filter(({ name }) => used.includes(name)).map(linkTo),
    };
  });
};

const checkFiles = (articles, sections) => {
  if (articles.length === 0) fail('content/articles', 'has no articles');

  const folder = join(OUT, 'articles');
  const pages = existsSync(folder)
    ? readdirSync(folder, { recursive: true }).filter(name =>
        name.endsWith('.html')
      )
    : [];
  const expected = [
    ...articles.map(({ slug }) => slug),
    ...sections.map(({ id }) => id),
  ].map(name => `${name}.html`);
  for (const name of expected)
    if (!pages.includes(name)) fail(`out/articles/${name}`, 'missing');
  for (const name of pages)
    if (!expected.includes(name)) fail(`out/articles/${name}`, 'unexpected');
  const isBuilt = name => pages.includes(`${name}.html`);
  return {
    articles: articles.filter(({ slug }) => isBuilt(slug)),
    sections: sections.filter(({ id }) => isBuilt(id)),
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

const checkEntry = sections => {
  const file = 'out/articles.html';
  const path = join(OUT, 'articles.html');
  if (!existsSync(path)) return fail(file, 'missing');

  const page = parsePage(readFileSync(path, 'utf8'));
  checkSingleH1(file, page);

  checkLinks(
    file,
    page.querySelectorAll('[data-slot="card"] a'),
    sections.flatMap(({ id, tagLinks }) => [`/articles/${id}`, ...tagLinks])
  );

  const intro = readFileSync(join(CONTENT, 'articles-intro.md'), 'utf8');
  checkContent(file, page, parseFragment(markdown.parse(intro)));
};

const checkSection = ({ id, title, articles, tagLinks }) => {
  const file = `out/articles/${id}.html`;
  const page = parsePage(
    readFileSync(join(OUT, `articles/${id}.html`), 'utf8')
  );

  const heading = checkSingleH1(file, page);
  if (heading !== title) fail(file, `h1 is "${heading}", expected "${title}"`);

  const canonical = page
    .querySelectorAll('link[rel="canonical"]')
    .map(node => node.getAttribute('href'));
  if (canonical.join() !== `${SITE}/articles/${id}`)
    fail(file, `canonical is ${JSON.stringify(canonical)}`);

  checkLinks(file, page.querySelectorAll('nav[aria-label="標籤"] a'), [
    `/articles/${id}`,
    ...tagLinks,
  ]);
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

const checkArticle = (article, articles, sections) => {
  const file = `out/articles/${article.slug}.html`;
  const html = readFileSync(join(OUT, `articles/${article.slug}.html`), 'utf8');
  const page = parsePage(html);

  const heading = checkSingleH1(file, page);
  if (heading !== article.title)
    fail(file, `h1 is "${heading}", expected "${article.title}"`);

  checkLinks(
    file,
    page.querySelectorAll('article header a'),
    sections
      .flatMap(section => section.articles)
      .find(({ slug }) => slug === article.slug)?.tagLinks ?? []
  );

  checkRelated(file, page, article, articles);

  const ids = new Set(page.querySelectorAll('[id]').map(node => node.id));
  for (const link of page.querySelectorAll('[href^="#"]')) {
    const href = link.getAttribute('href');
    if (!ids.has(decodeURIComponent(href.slice(1))))
      fail(file, `no element has the id of ${href}`);
  }

  const sources = page
    .querySelectorAll('[src]')
    .map(node => decodeURI(node.getAttribute('src')));
  const source = parseFragment(markdown.parse(article.body));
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

  checkMetadata(file, page, article);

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

const checkSitemap = (articles, sections) => {
  const file = 'out/sitemap.xml';
  const path = join(OUT, 'sitemap.xml');
  if (!existsSync(path)) return fail(file, 'missing');

  const actual = [
    ...readFileSync(path, 'utf8').matchAll(/<loc>(.*?)<\/loc>/g),
  ].map(([, url]) => new URL(url).href);
  const expected = [
    `${SITE}/`,
    `${SITE}/cv`,
    `${SITE}/articles`,
    ...sections.map(({ id }) => `${SITE}/articles/${id}`),
    ...articles.map(({ slug }) => `${SITE}/articles/${slug}`),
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
  const built = checkFiles(articles, sections);
  checkEntry(sections);
  built.sections.forEach(checkSection);
  built.articles.forEach(article => checkArticle(article, articles, sections));
  checkSitemap(articles, sections);
  checkComments(articles);
} else {
  fail(OUT, 'not found, run pnpm -F tod-blog build first');
}

if (failures.length > 0) {
  console.error(failures.join('\n'));
  process.exitCode = 1;
}
