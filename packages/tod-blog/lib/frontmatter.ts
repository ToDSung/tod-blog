import { readFileSync } from 'node:fs';
import path from 'node:path';

import { VFile } from 'vfile';
import { matter } from 'vfile-matter';

export const CONTENT_DIR = path.join(process.cwd(), 'content');

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const isCalendarDate = (value: string) => {
  const date = new Date(value);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
};

export const readMarkdown = (directory: string, fileName: string) => {
  const file = new VFile(readFileSync(path.join(directory, fileName)));

  try {
    matter(file, { strip: true });
  } catch (cause) {
    throw new Error(`${fileName}: invalid YAML frontmatter: ${cause}`, {
      cause,
    });
  }

  const data = file.data['matter'];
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

  return { content: String(file), fields, fail, readText, readDate };
};
