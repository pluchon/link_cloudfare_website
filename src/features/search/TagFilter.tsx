import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { bindBorderGlow } from '@/lib/border-glow';
import {
  escapeHtml,
  highlightRanges,
  matchField,
  type PreparedField,
  parseQuery,
  prepareField,
} from '@/lib/search-engine';

export interface TagGroupItem {
  tag: string;
  count: number;
  py: string;
}

export interface TagGroupData {
  letter: string;
  anchor: string;
  items: TagGroupItem[];
}

interface TagFilterProps {
  groups: TagGroupData[];
}

interface PreparedTagItem extends TagGroupItem {
  field: PreparedField;
}

const FIRST_ROWS = 3;
const STEP_ROWS = 2;

const tagHref = (tag: string) => `/tags/${encodeURIComponent(tag)}/`;

function countVisualLines(list: Element): number {
  const tops = new Set<number>();
  for (let i = 0; i < list.children.length; i++) {
    const li = list.children[i] as HTMLElement;
    if (li.hidden) continue;
    tops.add(Math.round(li.offsetTop));
  }
  return tops.size;
}

export default function TagFilter({ groups }: TagFilterProps) {
  const [query, setQuery] = useState('');
  const [expandedLines, setExpandedLines] = useState<Record<string, number>>({});
  const filterRef = useRef<HTMLLabelElement>(null);
  const groupsRef = useRef<HTMLDivElement>(null);

  const preparedGroups = useMemo(
    () =>
      groups.map((group) => ({
        ...group,
        items: group.items.map<PreparedTagItem>((item) => ({
          ...item,
          field: prepareField(item.tag, item.py),
        })),
      })),
    [groups],
  );

  const parsed = useMemo(() => parseQuery(query), [query]);
  const isFiltering = parsed.terms.length > 0;

  const filteredGroups = useMemo(() => {
    if (!isFiltering) {
      return preparedGroups.map((group) => ({
        ...group,
        matchedItems: group.items.map((item) => ({
          ...item,
          html: escapeHtml(item.tag),
        })),
      }));
    }

    return preparedGroups
      .map((group) => {
        const matchedItems: (PreparedTagItem & { html: string })[] = [];
        for (const item of group.items) {
          const ranges: [number, number][] = [];
          let ok = true;
          for (const term of parsed.terms) {
            const m = matchField(item.field, term, { allowTypo: true, collectAll: true });
            if (!m) {
              ok = false;
              break;
            }
            ranges.push(...m.ranges);
          }
          if (ok && parsed.phrase) {
            const pm = matchField(item.field, parsed.phrase, {
              allowTypo: false,
              collectAll: true,
            });
            if (pm) ranges.push(...pm.ranges);
          }
          if (ok) {
            matchedItems.push({ ...item, html: highlightRanges(item.tag, ranges) });
          }
        }
        return { ...group, matchedItems };
      })
      .filter((group) => group.matchedItems.length > 0);
  }, [preparedGroups, isFiltering, parsed]);

  useEffect(() => {
    const el = filterRef.current;
    if (!el) return;
    return bindBorderGlow(el);
  }, []);

  useEffect(() => {
    const container = groupsRef.current;
    if (!container) return;

    const clampAll = () => {
      const groupEls = container.querySelectorAll<HTMLElement>('[data-group]');
      groupEls.forEach((groupEl) => {
        const letter = groupEl.dataset.group || '';
        const list = groupEl.querySelector('.dict__tags');
        const items = groupEl.querySelectorAll<HTMLElement>('[data-tag-item]');
        const more = groupEl.querySelector<HTMLElement>('[data-more]');
        if (!list || !more) return;

        items.forEach((li) => {
          li.hidden = false;
        });
        more.hidden = true;

        if (isFiltering) return;

        const max = expandedLines[letter] ?? FIRST_ROWS;
        if (countVisualLines(list) <= max) return;
        more.hidden = false;
        for (let k = items.length - 1; k > 0; k--) {
          items[k].hidden = true;
          if (countVisualLines(list) <= max) break;
        }
      });
    };

    clampAll();
    let timer = 0;
    const onResize = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(clampAll, 120);
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', onResize);
    };
  }, [isFiltering, expandedLines, filteredGroups]);

  return (
    <div class="dict">
      <div
        class="dict__tools"
        data-reveal=""
        style={{ '--reveal-i': '2' } as Record<string, string>}
      >
        <label ref={filterRef} class="filter glow-field">
          <span class="glow-field__halo" aria-hidden="true" />
          <svg
            class="filter__icon"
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
            class="filter__input"
            type="search"
            value={query}
            onInput={(e) => setQuery((e.currentTarget as HTMLInputElement).value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query) setQuery('');
            }}
            placeholder="筛选标签"
            aria-label="筛选标签"
            autocomplete="off"
          />
        </label>
      </div>

      <div ref={groupsRef} class="dict__groups">
        {filteredGroups.map((group, i) => (
          <section
            key={group.letter}
            class="dict__group is-in"
            id={group.anchor}
            data-group={group.letter}
            data-reveal=""
            style={{ '--reveal-i': String(Math.min(i + 3, 9)) } as Record<string, string>}
          >
            <h2 class="dict__letter">{group.letter}</h2>
            <ul class="dict__tags">
              {group.matchedItems.map((item) => (
                <li key={item.tag} data-tag-item="">
                  <a class="chip" href={tagHref(item.tag)}>
                    <span class="chip__name" dangerouslySetInnerHTML={{ __html: item.html }} />
                    <span class="chip__count">{item.count}</span>
                  </a>
                </li>
              ))}
              <li data-more="" hidden>
                <button
                  class="chip chip--more"
                  type="button"
                  onClick={() =>
                    setExpandedLines((prev) => ({
                      ...prev,
                      [group.letter]: (prev[group.letter] ?? FIRST_ROWS) + STEP_ROWS,
                    }))
                  }
                >
                  更多...
                </button>
              </li>
            </ul>
          </section>
        ))}
      </div>

      {filteredGroups.length === 0 && (
        <div class="empty">
          <p>没有匹配内容</p>
        </div>
      )}
    </div>
  );
}
