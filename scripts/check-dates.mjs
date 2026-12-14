// 构建前校验所有已发布 Markdown 文章均包含手写 `date:` 元信息，
// 替代原本每次部署在 Cloudflare Pages 上强制 `git fetch --unshallow` 拉取全量历史的做法。
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const CONTENT_ROOT = path.resolve(process.cwd(), 'src/content');
const COLLECTIONS = ['project', 'tool', 'explore', 'daily', 'xiaomeng', 'notice', 'game'];
const DATE_RE = /^>?\s*date\s*[:：]\s*\d{4}-\d{1,2}-\d{1,2}/m;

const missing = [];

function scanDir(dir, relPrefix) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = `${relPrefix}/${entry.name}`;
    if (entry.isDirectory()) {
      scanDir(full, rel);
      continue;
    }
    if (!entry.name.endsWith('.md') || entry.name.startsWith('_')) continue;
    const text = readFileSync(full, 'utf8');
    if (!DATE_RE.test(text)) {
      missing.push(rel);
    }
  }
}

for (const col of COLLECTIONS) {
  scanDir(path.join(CONTENT_ROOT, col), col);
}

if (missing.length > 0) {
  console.error('[check-dates] 以下已发布文章缺少手写 `> date: YYYY-MM-DD` 行：');
  for (const file of missing) console.error(`  - src/content/${file}`);
  process.exit(1);
}

console.log('[check-dates] 所有已发布文章均包含有效手写日期');
