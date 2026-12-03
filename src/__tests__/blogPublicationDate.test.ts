import { expect, it } from 'vitest';
import { formatPublicationDate, publicationMonthKey, publicationMonthOptions } from '@/lib/blog/publicationDate';

it('uses the UTC publication day and month on either side of midnight', () => {
  const publishedAt = '2026-11-30T17:10:00-08:00';
  expect(formatPublicationDate(publishedAt)).toBe('December 1, 2026');
  expect(publicationMonthKey(publishedAt)).toBe('2026-12');
  expect(publicationMonthOptions([
    { publishedAt: '2026-11-28' }, { publishedAt }, { publishedAt: '2026-12-02' }, { publishedAt: '' },
  ])).toEqual([
    { value: '2026-12', label: 'December 2026' },
    { value: '2026-11', label: 'November 2026' },
  ]);
  expect(formatPublicationDate('')).toBe('');
});
