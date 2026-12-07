import { signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { AuthGuard, BrowserSession } from '../AuthGuard';
import { ConnectionState, ConnectionStateService } from '../services/connection-state.service';
import { ManagedPage, ManagedPlaylist, ManagedPlaylistItem } from '../services/managed-playlist';
import { YouTubeService } from '../services/youtube.service';
import { defaultVideoCriteria } from './managed-video-view';
import { libraryBudget, LibraryScan, PersonalLibraryService } from './personal-library.service';
import { indexLibrary, libraryResults } from './personal-library-view';

function playlist(id: string): ManagedPlaylist {
  return {playlistId: id, title: id, description: null, visibility: 'private', thumbnails: {},
    ownerChannelId: null, ownerChannelTitle: null, videoCount: null, publishedAt: null, defaultLanguage: null, podcastStatus: null};
}
function item(parent: string | null, id: string, videoId: string | null = 'abcdefghijk'): ManagedPlaylistItem {
  return {playlistId: parent, playlistItemId: id, videoId, title: 'Studio clip', position: 0, description: null,
    thumbnails: {}, videoOwnerChannelId: null, videoOwnerChannelTitle: null, addedByChannelId: null,
    addedAt: '2024-02-02T12:00:00Z', videoPublishedAt: null, duration: null, availability: 'unknown', hasRemovalIdentity: !!parent};
}
function page<T>(items: T[], nextPageToken: string | null = null): ManagedPage<T> {
  return {items, nextPageToken, hasMore: !!nextPageToken, isComplete: !nextPageToken, totalCount: null};
}

describe('Personal library', () => {
  let service: PersonalLibraryService;
  let youtube: jasmine.SpyObj<YouTubeService>;
  let session: ReturnType<typeof signal<BrowserSession | null>>;
  let connected: ReturnType<typeof signal<ConnectionState>>;

  beforeEach(() => {
    session = signal<BrowserSession | null>({userName: 'example'});
    connected = signal<ConnectionState>({kind: 'ready', status: {enabled: true, linked: true, connected: true}});
    youtube = jasmine.createSpyObj('YouTubeService', ['playlists', 'items']);
    TestBed.configureTestingModule({providers: [
      {provide: AuthGuard, useValue: {session}}, {provide: YouTubeService, useValue: youtube},
      {provide: ConnectionStateService, useValue: {state: connected}}
    ]});
    service = TestBed.inject(PersonalLibraryService);
  });

  it('enumerates playlist pages and merges item pages using no more than two concurrent workers', async () => {
    youtube.playlists.and.callFake(async token => token ? page([playlist('C')]) : page([playlist('A'), playlist('B')], 'next'));
    let active = 0;
    let peak = 0;
    youtube.items.and.callFake(async (id, token) => {
      peak = Math.max(peak, ++active);
      await Promise.resolve();
      active--;
      return token ? page([item(id, id + '2')]) : page([item(id, id + '1')], 'next');
    });
    const original = service.load();
    await service.load();
    await original;
    expect(peak).toBe(2);
    expect(youtube.playlists).toHaveBeenCalledTimes(2);
    expect(youtube.items).toHaveBeenCalledTimes(6);
    expect(service.state()?.phase).toBe('complete');
    expect(service.state()?.scan.units).toBe(20);
  });

  it('preserves progressed pages and resumes a failed continuation token', async () => {
    youtube.playlists.and.resolveTo(page([playlist('A')]));
    youtube.items.and.callFake(async (id, token) => {
      if (token) throw new HttpErrorResponse({status: 503});
      return page([item(id, 'first')], 'next');
    });
    await service.load();
    expect(service.state()?.phase).toBe('partial');
    expect(indexLibrary(service.state()!.displayed).items.length).toBe(1);
    youtube.items.and.resolveTo(page([item('A', 'second')]));
    await service.load();
    expect(service.state()?.phase).toBe('complete');
    expect(youtube.playlists).toHaveBeenCalledTimes(1);
    expect(youtube.items.calls.mostRecent().args[1]).toBe('next');
  });

  it('does not let continuation bypass the aggregate budget', async () => {
    youtube.playlists.and.callFake(async token => page(Array.from({length: 50}, (_, i) => playlist((token ? 50 : 0) + i + '')),
      token ? null : 'next'));
    youtube.items.and.resolveTo(page([]));
    await service.load();
    expect(service.state()?.phase).toBe('limited');
    expect(service.state()!.scan.units).toBeLessThanOrEqual(libraryBudget);
    expect(youtube.items).toHaveBeenCalledTimes(79);
    await service.load();
    expect(youtube.items).toHaveBeenCalledTimes(79);
  });

  it('halts the queue on a quota failure and does not replay requests', async () => {
    youtube.playlists.and.resolveTo(page(['A','B','C','D'].map(playlist)));
    youtube.items.and.rejectWith(new HttpErrorResponse({status: 503, error: {
      code: 'youtube_quota_exceeded', title: 'Quota exhausted', reference: 'example'
    }}));
    await service.load();
    expect(youtube.items).toHaveBeenCalledTimes(2);
    expect(service.state()?.error).toContain('example');
    expect(service.state()?.phase).toBe('partial');
  });

  it('stops active work and disregards late results when the account changes', async () => {
    youtube.playlists.and.resolveTo(page([playlist('A')]));
    let finish!: (result: ManagedPage<ManagedPlaylistItem>) => void;
    youtube.items.and.returnValue(new Promise(resolve => finish = resolve));
    const load = service.load();
    await Promise.resolve();
    await Promise.resolve();
    const abort = youtube.items.calls.mostRecent().args[2]!;
    service.stop();
    expect(abort.aborted).toBeTrue();
    expect(service.state()?.phase).toBe('cancelled');
    session.set({userName: 'other'});
    expect(service.state()).toBeNull();
    finish(page([item('A', 'late')]));
    await load;
    expect(service.state()).toBeNull();
  });

  it('preserves previous results on refresh failure and marks mutation invalidation as stale', async () => {
    youtube.playlists.and.resolveTo(page([playlist('A')]));
    youtube.items.and.resolveTo(page([item('A', 'first')]));
    await service.load();
    const previous = service.state()?.displayed;
    service.invalidate();
    expect(service.state()?.phase).toBe('stale');
    youtube.playlists.and.rejectWith(new HttpErrorResponse({status: 503}));
    await service.load(true);
    expect(service.state()?.displayed).toBe(previous);
    expect(service.state()?.phase).toBe('failed');
    connected.set({kind: 'ready', status: {enabled: true, linked: true, connected: false}});
    expect(service.state()).toBeNull();
  });

  it('groups by video, preserves missing-ID rows and applies same-occurrence filters before grouping', () => {
    const scan = new LibraryScan();
    scan.playlists.apply(page([playlist('A'), playlist('B')]), '');
    scan.itemsFor('A').apply(page([item('A', 'shared1'), item('A', 'shared2'), item(null, 'unknown', null)]), '');
    scan.itemsFor('B').apply(page([{...item('B', 'shared3'), addedAt: '2024-04-01T12:00:00Z'}, item(null, 'unknown', null)]), '');
    const index = indexLibrary(scan);
    expect(index.uniqueCount).toBe(1);
    expect(index.unknownCount).toBe(2);
    const grouped = libraryResults(index, defaultVideoCriteria, '', true, false);
    expect(grouped.items.length).toBe(3);
    expect(grouped.info.get(grouped.items[0])?.memberships.map(m => m.occurrences.length)).toEqual([2, 1]);
    expect(libraryResults(index, {...defaultVideoCriteria, addedFrom: '2024-04-01'}, 'A', false, false).items).toEqual([]);
    expect(libraryResults(index, defaultVideoCriteria, '', false, false).items.length).toBe(5);
  });

  it('keeps a repeated item token incomplete without issuing a third page request', async () => {
    youtube.playlists.and.resolveTo(page([playlist('A')]));
    youtube.items.and.callFake(async (id, token) => token
      ? page([item(id, 'second')], 'repeat') : page([item(id, 'first')], 'repeat'));
    await service.load();
    expect(service.state()?.phase).toBe('partial');
    expect(service.state()?.scan.contents.get('A')?.paginationIssue).toBeTrue();
    expect(indexLibrary(service.state()!.displayed).items.length).toBe(2);
    expect(youtube.items).toHaveBeenCalledTimes(2);
  });
});
