import { Texture } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { buildBookshelfBooks } from './books';
import type { RoomBook } from './types';

vi.mock('./finishes', () => ({ makeSpine: () => new Texture() }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('sleeps after hover and finishes returning a book even when the camera has stopped', () => {
  const context = {
    fillRect() {},
    createRadialGradient: () => ({ addColorStop() {} }),
  };
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => context }) });
  const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
  const book: RoomBook = {
    id: 'a',
    kind: 'daily',
    title: '测试',
    categoryLabel: '日常',
    summary: '',
    excerpt: '',
    readingLength: 100,
    headings: [],
    date: '',
    at: '',
    href: '/',
    coverColor: '#666666',
    tags: [],
  };
  const books = buildBookshelfBooks([
    {
      key: 'daily',
      hotspotId: 'shelf-daily',
      label: '日常',
      desc: '',
      href: '/',
      total: 1,
      books: [book],
    },
  ]);
  const position = books.hitMeshes[0].parent?.position;
  if (!position) throw new Error('Book hit mesh must follow its parent');
  const home = position.clone();
  for (const id of [book.id, null]) {
    books.setHovered(id);
    expect(books.tick(0.016, 0)).toBe(true);
    for (let i = 1; i < 60; i++) books.tick(0.016, i * 16);
    expect(books.tick(0.016, 960)).toBe(false);
    expect(position.equals(home)).toBe(id === null);
  }
  const arrived = vi.fn();
  books.openBook(book.id, false, arrived);
  expect(books.tick(0.016, 500)).toBe(true);
  expect(books.tick(0.016, 1300)).toBe(false);
  expect(arrived).toHaveBeenCalledWith(book);
  clock.mockReturnValue(1300);
  books.closeBook(false);
  expect(books.tick(0.016, 2000)).toBe(true);
  expect(books.tick(0.016, 2400)).toBe(false);
  expect(position.equals(home)).toBe(true);
  expect(books.getActiveBook()).toBeNull();
  books.dispose();
});
