import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Loader, LoaderContext } from 'astro/loaders';
import { resolvePublishedAt } from './git-date';
import { DATE_PREFIX, parseDoc, parseProfileDoc } from './meta-parser';

export interface PlainMarkdownOptions {
  /** 相对项目根目录，例如 src/content/blog */
  dir: string;
  /** 文件直接放在 dir 下时使用的分类名 */
  defaultCategory: string;
}

// watcher 看的是整个项目。不能只比前缀：src/content/notice_format.md 也以 src/content/notice 开头，
// 只比前缀的话，改模板文件它就会被当成一条公告
function isMarkdownIn(base: string, file: string): boolean {
  return file.endsWith('.md') && file.startsWith(base + path.sep);
}

async function listMarkdown(dir: string): Promise<string[]> {
  let items: import('node:fs').Dirent[];
  try {
    items = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }

  const found: string[] = [];
  for (const item of items) {
    const full = path.join(dir, item.name);
    if (item.isDirectory()) {
      found.push(...(await listMarkdown(full)));
    } else if (item.name.endsWith('.md')) {
      found.push(full);
    }
  }
  return found;
}

function toSlug(fileName: string): string {
  return fileName.replace(DATE_PREFIX, '').replace(/\s+/g, '-');
}

export function plainMarkdown(options: PlainMarkdownOptions): Loader {
  return {
    name: 'plain-markdown',

    async load(ctx: LoaderContext) {
      const root = fileURLToPath(ctx.config.root);
      const base = path.join(root, options.dir);

      async function sync(file: string): Promise<string | null> {
        const name = path.basename(file, '.md');
        // 下划线开头当草稿，不进集合
        if (name.startsWith('_')) return null;

        const raw = await fs.readFile(file, 'utf8');
        const parsed = parseDoc(raw, name);
        const publishedAt = await resolvePublishedAt(file, name, parsed.date);

        // 分类看它放在哪个子文件夹里
        const rel = path.relative(base, file);
        const folder = path.dirname(rel).split(path.sep)[0];
        const category = folder && folder !== '.' ? folder : options.defaultCategory;

        const slug = toSlug(name);
        const filePath = path.relative(root, file).split(path.sep).join('/');

        const data = await ctx.parseData({
          id: slug,
          filePath,
          data: {
            title: parsed.title,
            slug,
            summary: parsed.summary,
            publishedAt,
            category,
            tags: parsed.tags,
            repos: parsed.repos,
            video: parsed.video,
            music: parsed.music,
            speech: parsed.speech,
            play: parsed.play,
            cover: parsed.cover,
          },
        });

        ctx.store.set({
          id: slug,
          data,
          body: parsed.body,
          filePath,
          digest: ctx.generateDigest(raw + publishedAt.toISOString()),
          rendered: await ctx.renderMarkdown(parsed.body),
        });

        return slug;
      }

      ctx.store.clear();
      for (const file of await listMarkdown(base)) {
        try {
          await sync(file);
        } catch (error) {
          ctx.logger.error(`解析失败 ${file}：${(error as Error).message}`);
        }
      }

      if (ctx.watcher) {
        ctx.watcher.add(base);
        const onChange = async (changed: string) => {
          if (!isMarkdownIn(base, changed)) return;
          try {
            await sync(changed);
          } catch (error) {
            ctx.logger.error(`解析失败 ${changed}：${(error as Error).message}`);
          }
        };
        ctx.watcher.on('change', onChange);
        ctx.watcher.on('add', onChange);
        ctx.watcher.on('unlink', (removed: string) => {
          if (!isMarkdownIn(base, removed)) return;
          ctx.store.delete(toSlug(path.basename(removed, '.md')));
        });
      }
    },
  };
}

export function profileMarkdown(options: { dir: string }): Loader {
  return {
    name: 'profile-markdown',

    async load(ctx: LoaderContext) {
      const root = fileURLToPath(ctx.config.root);
      const base = path.join(root, options.dir);

      async function sync(file: string) {
        const name = path.basename(file, '.md');
        if (name.startsWith('_')) return;

        const raw = await fs.readFile(file, 'utf8');
        const parsed = parseProfileDoc(raw, name);
        const filePath = path.relative(root, file).split(path.sep).join('/');

        const data = await ctx.parseData({
          id: name,
          filePath,
          data: { title: parsed.title, skills: parsed.skills },
        });

        ctx.store.set({
          id: name,
          data,
          body: parsed.body,
          filePath,
          digest: ctx.generateDigest(raw),
          rendered: await ctx.renderMarkdown(parsed.body),
        });
      }

      ctx.store.clear();
      for (const file of await listMarkdown(base)) {
        try {
          await sync(file);
        } catch (error) {
          ctx.logger.error(`解析失败 ${file}：${(error as Error).message}`);
        }
      }

      if (ctx.watcher) {
        ctx.watcher.add(base);
        const onChange = async (changed: string) => {
          if (!isMarkdownIn(base, changed)) return;
          try {
            await sync(changed);
          } catch (error) {
            ctx.logger.error(`解析失败 ${changed}：${(error as Error).message}`);
          }
        };
        ctx.watcher.on('change', onChange);
        ctx.watcher.on('add', onChange);
        ctx.watcher.on('unlink', (removed: string) => {
          if (!isMarkdownIn(base, removed)) return;
          ctx.store.delete(path.basename(removed, '.md'));
        });
      }
    },
  };
}
