import { ManagedPlaylist, ManagedPlaylistItem } from '../services/managed-playlist';
import { defaultVideoCriteria, VideoCriteria, videoResults } from './managed-video-view';
import { watchUrl } from './managed-video';
import { LibraryScan } from './personal-library.service';

export interface LibraryMembership {
  playlist: ManagedPlaylist;
  occurrences: ManagedPlaylistItem[];
}

export interface LibraryRow {
  key: string;
  parent?: ManagedPlaylist;
  memberships: readonly LibraryMembership[];
}

function videoKey(item: ManagedPlaylistItem) {
  return watchUrl(item.videoId) ? 'video:' + item.videoId : occurrenceKey(item);
}

function occurrenceKey(item: ManagedPlaylistItem) {
  return JSON.stringify([item.playlistId, item.playlistItemId]);
}

export function indexLibrary(scan: LibraryScan) {
  const items: ManagedPlaylistItem[] = [];
  const parents = new Map<string, ManagedPlaylist>();
  const groups = new Map<string, Map<string, LibraryMembership>>();
  let unknownCount = 0;
  // Playlist enumeration order is independent of which worker completed first.
  for (const playlist of scan.playlists.items) {
    parents.set(playlist.playlistId, playlist);
    const sorted = videoResults(scan.contents.get(playlist.playlistId)?.items ?? [], defaultVideoCriteria);
    for (const source of sorted) {
      const item = source.playlistId ? source : {...source, playlistId: playlist.playlistId};
      const key = videoKey(item);
      if (!groups.has(key) && key.startsWith('[')) unknownCount++;
      const memberships = groups.get(key) ?? new Map<string, LibraryMembership>();
      const membership = memberships.get(playlist.playlistId) ?? {playlist, occurrences: []};
      membership.occurrences.push(item);
      memberships.set(playlist.playlistId, membership);
      groups.set(key, memberships);
      items.push(item);
    }
  }
  return {items, parents, groups, uniqueCount: groups.size - unknownCount, unknownCount};
}

export function libraryResults(index: ReturnType<typeof indexLibrary>, criteria: VideoCriteria,
    parentId: string, unique: boolean, membershipSort: boolean) {
  const target = parentId ? index.items.filter(item => item.playlistId === parentId) : index.items;
  // All occurrence-specific predicates are evaluated together before grouping.
  const matches = videoResults(target, {...criteria, sort: 'original'});
  const info = new Map<ManagedPlaylistItem, LibraryRow>();
  const representatives = new Map<string, ManagedPlaylistItem>();
  for (const item of matches) {
    const group = videoKey(item);
    if (unique && representatives.has(group)) continue;
    representatives.set(unique ? group : occurrenceKey(item), item);
    info.set(item, {
      key: unique ? group : occurrenceKey(item),
      parent: !unique && item.playlistId ? index.parents.get(item.playlistId) : undefined,
      memberships: [...(index.groups.get(group)?.values() ?? [])]
    });
  }
  const items = videoResults([...representatives.values()], {...defaultVideoCriteria, sort: criteria.sort});
  if (unique && membershipSort) items.sort((a, b) => info.get(b)!.memberships.length - info.get(a)!.memberships.length);
  const identified = items.filter(item => !!watchUrl(item.videoId)).length;
  return {items, info, identified, unidentified: items.length - identified};
}
