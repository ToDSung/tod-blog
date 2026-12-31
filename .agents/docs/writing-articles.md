# Adding and editing articles

This file covers the articles under `packages/tod-blog/content/articles`. Section 5 of [specs/articles-migration/spec.md](../../specs/articles-migration/spec.md) holds the full field formats and build checks.

Publish the owner's article as written. Do not change its tone or wording. Change only what this file lists. If you see a typo or an unclear passage, list it and ask the owner.

## Add an article

1. Create `<slug>.md` and fill in `title`, `description`, `date`, `tags`, and `related`.
2. Add the slug to its category in `content/articles-index.json`.
3. Pick tags from the tag table in `articles-index.json`.
4. Fill in `related` by the next section, without waiting for the owner to ask.
5. Write English proper nouns with their official capitalization, such as GitHub, TypeScript, and Next.js. Leave code, the titles of cited articles, and package names such as react-aria as they are.
6. Run `pnpm -F tod-blog build`, then `node packages/tod-blog/scripts/check-articles.mjs`.
7. In the report, list the related articles you chose with a one-sentence reason for each, so the owner can adjust them.

## Link related articles

Write `related` in the newer article, and list only the slugs of older articles. Both pages show the link, so leave the older article unchanged.

1. Read the title, description, and tags of every article and pick candidates:

   ```bash
   grep -nE '^(title|description|tags):' packages/tod-blog/content/articles/*.md
   ```

2. Read each candidate's body before you decide. An article is related if any of these holds:
   - One article mentions the other or continues from it.
   - Both cover the same event or experience, such as one job search or one job.
   - Both answer the same question, so a reader of one would want the other's view.
3. A shared tag alone does not make two articles related, because the tag page already lists them together.
4. Articles from the two categories may be related to each other.
5. List one to three articles. If none is related, write `related: []`.

If an edit changes an existing article's topic, check its `related` again.

## Import novels

The 「AI 小說」 section lives in `content/novels` and is not listed in `articles-index.json`. Each book has one folder. Its `index.md` is a handwritten introduction. A script generates the chapter files, such as `001.md`, from `reader/` in the novel repo.

The import is normally automatic. When `reader/` changes on the novel repo's main branch, its `.github/workflows/notify-tod-blog.yml` triggers `.github/workflows/update-novels.yml` here. That workflow imports, builds, checks, and then pushes straight to main. Nothing runs on a schedule. If the notification fails, run the workflow by hand from the GitHub Actions page, or run the import locally:

```bash
node packages/tod-blog/scripts/import-novels.mjs
```

1. `content/novels/source.json` records one hash per book: the git tree hash of the book's `reader/` folder in the novel repo. The script skips a book whose hash is unchanged. Otherwise it imports up to the latest chapter.
2. If you change the script's output format, pass `--force` to import the unchanged books again.
3. Do not edit a chapter file here. Edit it in the novel repo. The import picks it up after the merge into main.
4. The script fails if the novel repo deleted a chapter that is already imported here. If the deletion is intended, delete the matching chapter file here, then import again.
5. Put the author's note only in each book's introduction, not on chapter pages. If the writing model changes, update that note.
6. After a local import, build and check as in step 6 of "Add an article".
7. The workflow reads the novel repo with the secret `NOVEL_DEPLOY_KEY`, a read-only deploy key of that repo.
8. The novel repo triggers the workflow with the secret `TOD_BLOG_DISPATCH_TOKEN`, a fine-grained token that has only Actions read and write access to tod-blog. If the blog does not update after a novel merge, first check the novel repo's Actions page for a failed notification, such as an expired token.
