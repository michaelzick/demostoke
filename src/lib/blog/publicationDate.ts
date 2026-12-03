const dayFormatter = new Intl.DateTimeFormat('en-US', {
  year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC',
});

const monthFormatter = new Intl.DateTimeFormat('en-US', {
  year: 'numeric', month: 'long', timeZone: 'UTC',
});

export function formatPublicationDate(publishedAt: string) {
  const date = new Date(publishedAt);
  return Number.isFinite(date.getTime()) ? dayFormatter.format(date) : '';
}

export function publicationMonthKey(publishedAt: string) {
  const date = new Date(publishedAt);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function publicationMonthOptions(posts: { publishedAt: string }[]) {
  const months = new Map<string, string>();
  for (const { publishedAt } of posts) {
    const date = new Date(publishedAt);
    if (!Number.isFinite(date.getTime())) continue;
    const value = publicationMonthKey(publishedAt);
    if (!months.has(value)) months.set(value, monthFormatter.format(date));
  }
  return [...months.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([value, label]) => ({ value, label }));
}
