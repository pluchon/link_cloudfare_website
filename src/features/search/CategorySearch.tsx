import { render } from 'preact';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { bindBorderGlow } from '@/lib/border-glow';
import {
  escapeHtml,
  extractSnippet,
  highlightRanges,
  matchField,
  type ParsedQuery,
  type PreparedField,
  parseQuery,
  prepareField,
} from '@/lib/search-engine';

export interface SearchIndexItem {
  t: string;
  pt: string;
  s: string;
  ps: string;
  d: string;
  p: string;
  h: string;
  c: string;
  g: string[];
  pg: string[];
  k: string;
  pk: string;
  q: string;
  pq: string;
}

interface PreparedItem extends SearchIndexItem {
  ft: PreparedField;
  fs: PreparedField;
  fg: PreparedField[];
  fk: PreparedField;
  fq: PreparedField;
}

interface FullRow {
  h: string;
  b: string;
  pb?: string;
}

function isFullRow(row: unknown): row is FullRow {
  return (
    typeof row === 'object' &&
    row !== null &&
    'h' in row &&
    typeof row.h === 'string' &&
    'b' in row &&
    typeof row.b === 'string' &&
    (!('pb' in row) || typeof row.pb === 'string')
  );
}

interface SearchHit {
  item: PreparedItem;
  score: number;
  inBody: boolean;
  bodyField: PreparedField;
  titleRanges: [number, number][];
  summaryRanges: [number, number][];
}

interface CategorySearchProps {
  title: string;
  items: SearchIndexItem[];
  fullIndexUrls: string[];
}

declare global {
  interface Window {
    nnMarkNew?: (root?: ParentNode) => void;
  }
}

function runSearch(
  index: PreparedItem[],
  full: Record<string, PreparedField> | null,
  parsed: ParsedQuery,
): SearchHit[] {
  const hits: SearchHit[] = [];
  const { terms, phrase } = parsed;

  for (const item of index) {
    const bodyField = full?.[item.h] ? full[item.h] : item.fq;
    let score = 0;
    let inBody = false;
    const titleRanges: [number, number][] = [];
    const summaryRanges: [number, number][] = [];
    let matchedAll = true;

    for (const term of terms) {
      let gain = 0;

      const tm = matchField(item.ft, term, { allowTypo: true, collectAll: true });
      if (tm) {
        const atStart = tm.ranges.some((r) => r[0] === 0);
        gain += (atStart ? 12 : 8.5) * tm.quality;
        titleRanges.push(...tm.ranges);
      }

      let bestTagScore = 0;
      for (const gf of item.fg) {
        const gm = matchField(gf, term, { allowTypo: true });
        if (gm) {
          const fullTag = gm.ranges.some((r) => r[0] === 0 && r[1] === gf.raw.length);
          const sc = (fullTag ? 6.5 : 4.5) * gm.quality;
          if (sc > bestTagScore) bestTagScore = sc;
        }
      }
      gain += bestTagScore;

      const sm = matchField(item.fs, term, { allowTypo: true, collectAll: true });
      if (sm) {
        gain += 3.2 * sm.quality;
        summaryRanges.push(...sm.ranges);
      }

      if (item.fk.raw) {
        const km = matchField(item.fk, term, { allowTypo: false });
        if (km) gain += 2.2 * km.quality;
      }

      const bm = matchField(bodyField, term, { isBody: true, allowTypo: false, collectAll: true });
      if (bm) {
        gain += (1.1 + bm.count * 0.3) * bm.quality;
        inBody = true;
      }

      if (!gain) {
        matchedAll = false;
        break;
      }
      score += gain;
    }

    if (!matchedAll) continue;

    if (phrase) {
      const pt = matchField(item.ft, phrase, { allowTypo: false, collectAll: true });
      if (pt) {
        score += 4.5 * pt.quality;
        titleRanges.push(...pt.ranges);
      }
      for (const gf of item.fg) {
        const pgm = matchField(gf, phrase, { allowTypo: false });
        if (pgm) {
          score += 2.5 * pgm.quality;
          break;
        }
      }
      const ps = matchField(item.fs, phrase, { allowTypo: false, collectAll: true });
      if (ps) {
        score += 1.8 * ps.quality;
        summaryRanges.push(...ps.ranges);
      }
      const pb = matchField(bodyField, phrase, { isBody: true, allowTypo: false });
      if (pb) score += 1.2 * pb.quality;
    }

    hits.push({ item, score, inBody, bodyField, titleRanges, summaryRanges });
  }

  hits.sort((a, b) => b.score - a.score || (a.item.p < b.item.p ? 1 : -1));
  return hits;
}

function SearchResultsList({ hits, parsed }: { hits: SearchHit[]; parsed: ParsedQuery }) {
  return (
    <>
      {hits.map((hit, i) => {
        const { item } = hit;
        const titleHtml = highlightRanges(item.t, hit.titleRanges);
        let summaryHtml: string;
        if (hit.summaryRanges.length > 0) {
          summaryHtml = highlightRanges(item.s, hit.summaryRanges);
        } else if (hit.inBody) {
          const snip = extractSnippet(hit.bodyField, parsed.terms, parsed.phrase);
          summaryHtml = snip ? highlightRanges(snip.text, snip.ranges) : escapeHtml(item.s);
        } else {
          summaryHtml = escapeHtml(item.s);
        }

        return (
          <article
            key={item.h}
            class="entry is-in"
            data-reveal=""
            style={{ '--reveal-i': String(Math.min(i, 7)) } as Record<string, string>}
          >
            <div class="entry__cover-wrap">
              {item.c ? (
                <img class="entry__cover" src={item.c} alt="" loading="lazy" />
              ) : (
                <div class="entry__cover cover-ph">封面待补</div>
              )}
            </div>
            <div class="entry__body">
              <div class="entry__date">
                <time dateTime={item.p}>{item.d}</time>
                <span class="new-badge" data-new-since={item.p} hidden>
                  NEW
                </span>
              </div>
              <h3 class="entry__title">
                <a href={item.h} dangerouslySetInnerHTML={{ __html: titleHtml }} />
              </h3>
              <p class="entry__summary" dangerouslySetInnerHTML={{ __html: summaryHtml }} />
            </div>
            <a class="entry__hit" href={item.h} aria-label={item.t}>
              <span class="sr-only">{item.t}</span>
            </a>
          </article>
        );
      })}
    </>
  );
}

export default function CategorySearch({ title, items, fullIndexUrls }: CategorySearchProps) {
  const [query, setQuery] = useState('');
  const [fullMap, setFullMap] = useState<Record<string, PreparedField> | null>(null);
  const request = useRef<AbortController | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  const prepared = useMemo<PreparedItem[]>(
    () =>
      items.map((item) => ({
        ...item,
        ft: prepareField(item.t, item.pt || ''),
        fs: prepareField(item.s, item.ps || ''),
        fg: (item.g || []).map((tag, i) => prepareField(tag, item.pg?.[i] || '')),
        fk: prepareField(item.k || '', item.pk || ''),
        fq: prepareField(item.q || '', item.pq || ''),
      })),
    [items],
  );

  const loadFull = useCallback(() => {
    if (fullMap || request.current || !fullIndexUrls.length) return;
    const controller = new AbortController();
    request.current = controller;
    Promise.all(
      fullIndexUrls.map(async (url) => {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) throw new Error(String(response.status));
        const rows: unknown = await response.json();
        if (!Array.isArray(rows) || !rows.every(isFullRow)) throw new Error('Invalid search index');
        return rows;
      }),
    )
      .then((parts) => {
        if (controller.signal.aborted || !boxRef.current?.isConnected) return;
        const map: Record<string, PreparedField> = {};
        for (const rows of parts) {
          for (const row of rows) map[row.h] = prepareField(row.b, row.pb ?? '');
        }
        setFullMap(map);
      })
      .catch(() => {
        // 保留标题和摘要匹配，下一次聚焦可再次尝试全文。
        controller.abort();
      })
      .finally(() => {
        if (request.current === controller) request.current = null;
      });
  }, [fullIndexUrls, fullMap]);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    return bindBorderGlow(el);
  }, []);

  const parsed = useMemo(() => parseQuery(query), [query]);
  const hits = useMemo(
    () => (parsed.terms.length > 0 ? runSearch(prepared, fullMap, parsed) : []),
    [prepared, fullMap, parsed],
  );

  // 结果容器在岛外。提交本轮 DOM 时同步更新，避免快速输入时在下一轮 Hook 执行中嵌套 render。
  useLayoutEffect(() => {
    const main = boxRef.current?.closest('main');
    if (!main?.isConnected) return;
    const list = main.querySelector<HTMLElement>('[data-entry-list]');
    const results = main.querySelector<HTMLElement>('[data-search-results]');
    const empty = main.querySelector<HTMLElement>('[data-search-empty]');
    const pagination = main.querySelector<HTMLElement>('[data-pagination]');
    if (!results) return;

    if (!parsed.terms.length) {
      results.hidden = true;
      render(null, results);
      if (empty) empty.hidden = true;
      if (list) list.hidden = false;
      if (pagination) pagination.hidden = false;
      if (list?.parentElement && pagination) {
        list.parentElement.dataset.reserve = '1';
      }
      return;
    }

    loadFull();
    if (list) list.hidden = true;
    if (pagination) pagination.hidden = true;
    if (list?.parentElement) list.parentElement.dataset.reserve = '';

    render(<SearchResultsList hits={hits} parsed={parsed} />, results);
    window.nnMarkNew?.(results);
    results.hidden = hits.length === 0;
    if (empty) empty.hidden = hits.length > 0;
  }, [hits, parsed, loadFull]);

  useLayoutEffect(() => {
    const results = boxRef.current
      ?.closest('main')
      ?.querySelector<HTMLElement>('[data-search-results]');
    return () => {
      request.current?.abort();
      request.current = null;
      if (results) render(null, results);
    };
  }, []);

  return (
    <div
      ref={boxRef}
      class="search glow-field"
      data-reveal=""
      style={{ '--reveal-i': '2' } as Record<string, string>}
    >
      <span class="glow-field__halo" aria-hidden="true" />
      <svg
        class="search__icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.5"
        aria-hidden="true"
      >
        <circle cx="11" cy="11" r="7" />
        <path d="M20 20l-3.5-3.5" stroke-linecap="round" />
      </svg>
      <input
        class="search__input"
        type="search"
        value={query}
        onInput={(e) => setQuery((e.currentTarget as HTMLInputElement).value)}
        onFocus={loadFull}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && query) {
            setQuery('');
          }
        }}
        placeholder="搜索标题或内容"
        aria-label={`在${title}中搜索`}
        autocomplete="off"
      />
    </div>
  );
}
