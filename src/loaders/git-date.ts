import { execFileSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { DATE_PREFIX } from './meta-parser';

// git 提交时间比文件修改时间可靠：克隆仓库会把 mtime 全部重置成克隆那一刻。
// 缓存避免 dev server 在 git commit 占着 index.lock 时退回 mtime 导致老文章日期跳到今天。
const gitDateCache = new Map<string, number>();

function runGit(args: string[]): string | null {
  try {
    return execFileSync('git', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

/** 查询文件首次进入版本库的时间（--follow 追踪重命名，取最早那条提交） */
export function gitDate(file: string): Date | null {
  const query = () => runGit(['log', '--follow', '--format=%aI', '--', file]);

  let out = query();
  if (out === null) out = query();

  if (out === null) {
    const cached = gitDateCache.get(file);
    return cached === undefined ? null : new Date(cached);
  }

  if (!out) return null;

  const last = out.split('\n').at(-1)?.trim();
  if (!last) return null;
  const d = new Date(last);
  if (Number.isNaN(d.valueOf())) return null;

  gitDateCache.set(file, d.valueOf());
  return d;
}

/** 日期优先级：手写 date: 行 > 文件名 YYYY-MM-DD- 前缀 > git 首次提交 > 文件修改时间 */
export async function resolvePublishedAt(
  file: string,
  fileName: string,
  explicitDate?: Date,
): Promise<Date> {
  if (explicitDate) return explicitDate;
  const prefix = fileName.match(DATE_PREFIX);
  if (prefix) return new Date(`${prefix[1]}-${prefix[2]}-${prefix[3]}T00:00:00Z`);
  return gitDate(file) ?? (await fs.stat(file)).mtime;
}
