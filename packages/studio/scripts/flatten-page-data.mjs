import { access, readdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';

const OUT = path.join(import.meta.dirname, '../out');

// On Windows, Next writes `__next.loras/__PAGE__.txt`, but its router asks for
// `__next.loras.__PAGE__.txt`, and shows an empty page when it is not found.
const entries = await readdir(OUT, { recursive: true, withFileTypes: true });
const folders = new Set();
for (const entry of entries.filter(item => item.isFile())) {
  const file = path.join(entry.parentPath, entry.name);
  const parts = path.relative(OUT, file).split(path.sep);
  const start = parts
    .slice(0, -1)
    .findIndex(part => part.startsWith('__next.'));
  if (start === -1) continue;
  const parents = parts.slice(0, start);
  await rename(file, path.join(OUT, ...parents, parts.slice(start).join('.')));
  folders.add(path.join(OUT, ...parents, parts[start]));
}
for (const folder of folders) await rm(folder, { recursive: true });

const PAGE_DATA = 'loras/__next.loras.__PAGE__.txt';
await access(path.join(OUT, PAGE_DATA)).catch(cause => {
  throw new Error(
    `The export has no ${PAGE_DATA}, so a click on a link to /loras would show an empty page.`,
    { cause }
  );
});
