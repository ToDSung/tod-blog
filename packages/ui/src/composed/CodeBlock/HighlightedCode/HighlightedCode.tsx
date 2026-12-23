'use client';

import { Fragment, use } from 'react';
import { createHighlighterCore } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';

import type { CSSProperties } from 'react';
import type { HighlighterCore, LanguageInput } from 'shiki/core';

type GrammarLoader = Extract<LanguageInput, () => unknown>;

const GRAMMARS = new Map<string, GrammarLoader>([
  ['bash', () => import('shiki/langs/bash.mjs')],
  ['css', () => import('shiki/langs/css.mjs')],
  ['html', () => import('shiki/langs/html.mjs')],
  ['javascript', () => import('shiki/langs/javascript.mjs')],
  ['json', () => import('shiki/langs/json.mjs')],
  ['jsx', () => import('shiki/langs/jsx.mjs')],
  ['python', () => import('shiki/langs/python.mjs')],
  ['scss', () => import('shiki/langs/scss.mjs')],
  ['tsx', () => import('shiki/langs/tsx.mjs')],
  ['typescript', () => import('shiki/langs/typescript.mjs')],
]);

const ALIASES = new Map([
  ['js', 'javascript'],
  ['py', 'python'],
  ['sh', 'bash'],
  ['shell', 'bash'],
  ['ts', 'typescript'],
]);

let highlighterPromise: Promise<HighlighterCore> | undefined;

const getHighlighter = () => {
  highlighterPromise ??= createHighlighterCore({
    engine: createJavaScriptRegexEngine(),
    themes: [
      import('shiki/themes/github-light-default.mjs'),
      import('shiki/themes/github-dark-default.mjs'),
    ],
  });
  return highlighterPromise;
};

const loadGrammar = async (grammar: GrammarLoader) => {
  try {
    const highlighter = await getHighlighter();
    await highlighter.loadLanguage(grammar);
    return highlighter;
  } catch {
    // A chunk that fails to load must not take the readable plain code down.
    return null;
  }
};

const loadedGrammars = new Map<
  GrammarLoader,
  Promise<HighlighterCore | null>
>();

const getLoadedGrammar = (grammar: GrammarLoader) => {
  const cached = loadedGrammars.get(grammar);
  if (cached) return cached;

  const loading = loadGrammar(grammar);
  loadedGrammars.set(grammar, loading);
  return loading;
};

export interface HighlightedCodeProps {
  code: string;
  language?: string;
}

const HighlightedCode = ({ code, language = '' }: HighlightedCodeProps) => {
  const name = language.toLowerCase();
  const lang = ALIASES.get(name) ?? name;
  const grammar = GRAMMARS.get(lang);
  const highlighter = grammar ? use(getLoadedGrammar(grammar)) : null;

  if (!highlighter) return code;

  const tokens = highlighter
    .codeToTokens(code, {
      defaultColor: false,
      lang,
      themes: { dark: 'github-dark-default', light: 'github-light-default' },
    })
    .tokens.flat();
  const last = tokens.at(-1);

  return (
    <span className='[&>span]:text-(--shiki-light) dark:[&>span]:text-(--shiki-dark)'>
      {tokens.map(({ content, htmlStyle, offset }, index) => {
        const previous = tokens[index - 1];

        return (
          <Fragment key={offset}>
            {/* Tokens carry no line breaks, so the gaps come from the source. */}
            {code.slice(
              previous ? previous.offset + previous.content.length : 0,
              offset
            )}
            <span style={htmlStyle as CSSProperties}>{content}</span>
          </Fragment>
        );
      })}
      {code.slice(last ? last.offset + last.content.length : 0)}
    </span>
  );
};

export default HighlightedCode;
