import { ManagedPlaylistItem } from '../services/managed-playlist';

export function watchUrl(id: string | null) {
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? 'https://www.youtube.com/watch?v=' + id : null;
}

export function parseVideoInput(value: string): string | null {
  const input = value.trim();
  if (watchUrl(input)) return input;
  try {
    const url = new URL(input);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    const parts = url.pathname.split('/').filter(Boolean);
    let id: string | null = null;
    if (url.hostname === 'youtu.be' && parts.length === 1) id = parts[0];
    if (['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(url.hostname)) {
      id = url.searchParams.get('v') ?? (parts.length === 2 && ['shorts', 'live', 'embed'].includes(parts[0]) ? parts[1] : null);
    }
    return watchUrl(id) ? id : null;
  } catch { return null; }
}

export function videoTitle(item: ManagedPlaylistItem) { return item.title ?? 'Video details unavailable'; }
export function videoThumbnail(item: ManagedPlaylistItem) {
  return ['medium', 'high', 'standard', 'maxres', 'default'].map(size => item.thumbnails[size]?.url).find(Boolean) ?? '';
}

export function loadedVideoCount(loaded: number, total: number | null, complete: boolean, more: boolean) {
  if (complete) return loaded + (loaded === 1 ? ' video' : ' videos');
  if (total !== null && total >= loaded) return `${loaded} of ${total} videos loaded`;
  return `${loaded} videos loaded${more ? ' · more available' : ''}`;
}
