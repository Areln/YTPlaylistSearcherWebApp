import { ManagedPlaylistItem } from '../services/managed-playlist';
import { defaultVideoCriteria, invalidVideoRange, videoResults } from './managed-video-view';

function row(id: string, position: number, fields: Partial<ManagedPlaylistItem> = {}): ManagedPlaylistItem {
  return {
    playlistItemId: id, playlistId: 'PL-test', videoId: 'abcdefghijk', position, title: null, description: null,
    thumbnails: {}, videoOwnerChannelId: null, videoOwnerChannelTitle: null, addedByChannelId: null, addedAt: null,
    videoPublishedAt: null, duration: null, availability: 'unknown', hasRemovalIdentity: true, ...fields
  };
}

describe('Managed video view', () => {
  const rows = [
    row('a', 2, {title: 'Studio Light', videoOwnerChannelTitle: 'Alice', addedAt: '2024-02-02T12:00:00Z', videoPublishedAt: '2023-01-01T12:00:00Z'}),
    row('b', 1, {title: 'Camera Light', videoOwnerChannelTitle: 'Alice', addedAt: '2024-02-01T23:00:00Z', videoPublishedAt: '2023-02-01T12:00:00Z'}),
    row('c', 0, {availability: 'unavailable'})
  ];

  it('matches case-insensitive terms across title and channel and preserves duplicate video occurrences', () => {
    expect(videoResults(rows, {...defaultVideoCriteria, query: '  ALICE   lig  '}).map(i => i.playlistItemId)).toEqual(['b', 'a']);
    expect(videoResults(rows, {...defaultVideoCriteria, query: 'missing'})).toEqual([]);
  });

  it('sorts title, channel and separate dates with missing values last and restores original positions', () => {
    const ids = (sort: typeof defaultVideoCriteria.sort) =>
      videoResults(rows, {...defaultVideoCriteria, sort}).map(i => i.playlistItemId);
    expect(ids('title-desc')).toEqual(['a', 'b', 'c']);
    expect(ids('channel-desc')).toEqual(['b', 'a', 'c']);
    expect(ids('added-desc')).toEqual(['a', 'b', 'c']);
    expect(ids('published-desc')).toEqual(['b', 'a', 'c']);
    expect(ids('original')).toEqual(['c', 'b', 'a']);
    expect(rows.map(i => i.playlistItemId)).toEqual(['a', 'b', 'c']);
  });

  it('combines inclusive UTC date ranges with channel, search, and metadata status', () => {
    expect(videoResults(rows, {...defaultVideoCriteria, query: 'light', channel: 'name:Alice', addedFrom: '2024-02-01',
      addedTo: '2024-02-01', publishedFrom: '2023-02-01'}).map(i => i.playlistItemId)).toEqual(['b']);
    expect(videoResults(rows, {...defaultVideoCriteria, channel: 'missing', status: 'unavailable'})).toEqual([rows[2]]);
    expect(invalidVideoRange({...defaultVideoCriteria, addedFrom: '2024-02-02', addedTo: '2024-01-01'})).toBeTrue();
  });
});
