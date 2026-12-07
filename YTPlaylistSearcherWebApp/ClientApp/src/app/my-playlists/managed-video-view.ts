import { ManagedPlaylistItem } from '../services/managed-playlist';

export const videoSortOptions = [
  ['original', 'Original playlist order'],
  ['title-asc', 'Title A–Z'], ['title-desc', 'Title Z–A'],
  ['channel-asc', 'Channel A–Z'], ['channel-desc', 'Channel Z–A'],
  ['added-desc', 'Date added · newest'], ['added-asc', 'Date added · oldest'],
  ['published-desc', 'Publication date · newest'], ['published-asc', 'Publication date · oldest']
] as const;

export interface VideoCriteria {
  query: string;
  sort: typeof videoSortOptions[number][0];
  channel: string;
  status: '' | 'unknown' | 'unavailable';
  addedFrom: string;
  addedTo: string;
  publishedFrom: string;
  publishedTo: string;
}

export const defaultVideoCriteria: VideoCriteria = {
  query: '', sort: 'original', channel: '', status: '', addedFrom: '', addedTo: '', publishedFrom: '', publishedTo: ''
};

export function hasVideoCriteria(criteria: VideoCriteria) {
  return !!(criteria.query.trim() || criteria.sort !== 'original' || criteria.channel || criteria.status ||
    criteria.addedFrom || criteria.addedTo || criteria.publishedFrom || criteria.publishedTo);
}

export function invalidVideoRange(criteria: VideoCriteria) {
  return !!((criteria.addedFrom && criteria.addedTo && criteria.addedFrom > criteria.addedTo) ||
    (criteria.publishedFrom && criteria.publishedTo && criteria.publishedFrom > criteria.publishedTo));
}

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
const unknownChannel = 'missing';

export function channelOptions(items: readonly ManagedPlaylistItem[], selected: string) {
  const options = new Map<string, string>();
  for (const item of items) {
    const key = channelKey(item);
    if (!options.has(key)) options.set(key, item.videoOwnerChannelTitle ?? 'Channel unavailable');
  }
  if (selected && !options.has(selected)) {
    options.set(selected, selected === unknownChannel ? 'Channel unavailable' : selected.slice(5));
  }
  return [...options].sort((a, b) => collator.compare(a[1], b[1]));
}

function channelKey(item: ManagedPlaylistItem) {
  return item.videoOwnerChannelTitle ? 'name:' + item.videoOwnerChannelTitle : unknownChannel;
}

function dateRange(value: string | null, from: string, to: string) {
  if (!from && !to) return true;
  if (!value) return false;
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return false;
  const date = new Date(timestamp).toISOString().slice(0, 10);
  return (!from || date >= from) && (!to || date <= to);
}

function sortValue(item: ManagedPlaylistItem, sort: VideoCriteria['sort']) {
  if (sort.startsWith('title')) return item.title;
  if (sort.startsWith('channel')) return item.videoOwnerChannelTitle;
  const date = sort.startsWith('added') ? item.addedAt : item.videoPublishedAt;
  const timestamp = date ? Date.parse(date) : NaN;
  return Number.isFinite(timestamp) ? timestamp : null;
}

export function videoResults(items: readonly ManagedPlaylistItem[], criteria: VideoCriteria) {
  const terms = criteria.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = items.map((item, index) => ({ item, index, value: sortValue(item, criteria.sort) }))
    .filter(({item}) => {
      const title = item.title?.toLowerCase() ?? '';
      const channel = item.videoOwnerChannelTitle?.toLowerCase() ?? '';
      return terms.every(term => title.includes(term) || channel.includes(term)) &&
        (!criteria.channel || channelKey(item) === criteria.channel) &&
        (!criteria.status || item.availability === criteria.status) &&
        dateRange(item.addedAt, criteria.addedFrom, criteria.addedTo) &&
        dateRange(item.videoPublishedAt, criteria.publishedFrom, criteria.publishedTo);
    });

  const direction = criteria.sort.endsWith('-desc') ? -1 : 1;
  return matches.sort((a, b) => {
    if (criteria.sort !== 'original') {
      if (a.value === null && b.value !== null) return 1;
      if (a.value !== null && b.value === null) return -1;
      if (a.value !== null && b.value !== null) {
        const order = typeof a.value === 'number' && typeof b.value === 'number'
          ? a.value - b.value : collator.compare(String(a.value), String(b.value));
        if (order) return order * direction;
      }
    }
    return (a.item.position ?? Infinity) - (b.item.position ?? Infinity) || a.index - b.index;
  }).map(row => row.item);
}
