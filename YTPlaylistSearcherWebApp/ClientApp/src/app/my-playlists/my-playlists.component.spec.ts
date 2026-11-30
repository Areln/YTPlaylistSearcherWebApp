import { MatDialog } from '@angular/material/dialog';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { DestroyRef, Injector } from '@angular/core';
import { AuthGuard, BrowserSession } from '../AuthGuard';
import { clampPanelWidth, readPanelWidth } from './playlist-panel-width';
import { MyPlaylistsComponent } from './my-playlists.component';
import { ManagedPage, ManagedPlaylist, ManagedPlaylistItem } from '../services/managed-playlist';
import { ConnectionStateService } from '../services/connection-state.service';
import { YouTubeService } from '../services/youtube.service';

function page<T>(items: T[], nextPageToken: string | null = null, totalCount: number | null = null,
  isComplete = !nextPageToken): ManagedPage<T> {
  return { items, nextPageToken, totalCount, hasMore: !!nextPageToken, isComplete };
}

describe('My Playlists operations', () => {
  const playlist: ManagedPlaylist = {
    playlistId: 'PL-test', title: 'Playlist', description: null, visibility: 'private',
    thumbnails: {}, ownerChannelId: null, ownerChannelTitle: null, videoCount: null,
    publishedAt: null, defaultLanguage: null, podcastStatus: null
  };
  const item = (id: string): ManagedPlaylistItem => ({
    playlistItemId: id, videoId: 'abcdefghijk', playlistId: playlist.playlistId, title: null, description: null,
    position: null, thumbnails: {}, videoOwnerChannelId: null, videoOwnerChannelTitle: null, addedByChannelId: null,
    addedAt: null, videoPublishedAt: null, duration: null, availability: 'unknown', hasRemovalIdentity: true
  });

  let service: jasmine.SpyObj<YouTubeService>;
  let component: MyPlaylistsComponent;
  let session: BrowserSession | undefined;

  beforeEach(() => {
    service = jasmine.createSpyObj('YouTubeService', ['add', 'items', 'save', 'playlists', 'playlist', 'remove', 'deletePlaylist']);
    session = undefined;
    const router = { navigate: async (path: string[]) => { await component.openRoute(path[1]); return true; } } as unknown as Router;
    component = new MyPlaylistsComponent(service, {} as ActivatedRoute, {} as ConnectionStateService,
      router, { session: () => session } as unknown as AuthGuard, {} as Injector, {} as DestroyRef, {} as MatDialog);
    component.playlistCollection.upsert(playlist);
    component.selected = playlist;
    component.itemCollection.apply(page([item('old')]), '');
    component.videoInput = '';
  });

  it('reports a confirmed add separately from a failed follow-up and blocks a second add', async () => {
    component.videoInput = 'abcdefghijk';
    service.add.and.resolveTo(undefined);
    service.items.and.rejectWith(new HttpErrorResponse({ status: 0 }));

    await component.addVideo();
    expect(component.notice).toBe('Video added.');
    expect(component.error).toContain('The change was saved');
    expect(component.items[0].playlistItemId).toBe('old');
    expect(component.needsRefresh).toBeTrue();
    expect(component.busy).toBeFalse();

    await component.addVideo();
    expect(service.add).toHaveBeenCalledTimes(1);
    service.items.and.resolveTo(page([item('new')]));
    await component.refreshAfterError();
    expect(component.needsRefresh).toBeFalse();
    expect(component.items[0].playlistItemId).toBe('new');
  });

  it('requires a read before retrying an uncertain write', async () => {
    component.videoInput = 'abcdefghijk';
    service.add.and.rejectWith(new HttpErrorResponse({ status: 502, error: {
      code: 'youtube_write_uncertain', title: 'Refresh before trying again.', reference: 'test-ref'
    } }));
    await component.addVideo();
    await component.addVideo();
    expect(service.add).toHaveBeenCalledTimes(1);
    expect(component.needsRefresh).toBeTrue();
    expect(component.error).toContain('test-ref');
    expect(component.busy).toBeFalse();
  });

  it('guards selection and duplicate submissions while an add is pending', async () => {
    let finish: () => void = () => {};
    service.add.and.returnValue(new Promise(resolve => finish = () => resolve({})));
    service.items.and.resolveTo(page([]));
    component.videoInput = 'abcdefghijk';
    const first = component.addVideo();
    await component.addVideo();
    component.edit({ ...playlist, playlistId: 'PL-other' });
    expect(component.selected?.playlistId).toBe('PL-test');
    expect(service.add).toHaveBeenCalledTimes(1);
    finish();
    await first;
    expect(component.busy).toBeFalse();
  });

  it('appends playlist pages and updates overlapping records by playlist ID', async () => {
    const second = { ...playlist, playlistId: 'PL-other', title: null };
    service.playlists.and.resolveTo(page([playlist], 'next', 2));
    await component.reloadPlaylists();
    expect(component.playlistCollection.isComplete).toBeFalse();
    service.playlists.and.resolveTo(page([{ ...playlist, title: 'Updated' }, second], null, 2, false));
    await component.morePlaylists();
    expect(service.playlists).toHaveBeenCalledWith('next');
    expect(component.playlists.map(row => row.title)).toEqual(['Updated', null]);
    expect(component.playlistCollection.isComplete).toBeTrue();
  });

  it('appends distinct duplicate occurrences and only merges overlapping playlist item IDs', async () => {
    service.items.and.resolveTo(page([item('a')], 'next', 2));
    await component.openRoute(playlist.playlistId);
    expect(component.itemCollection.isComplete).toBeFalse();
    service.items.and.resolveTo(page([{ ...item('a'), position: 2 }, item('b')], null, 2, false));
    await component.moreItems();
    expect(service.items).toHaveBeenCalledWith('PL-test', 'next');
    expect(component.items.map(row => [row.playlistItemId, row.videoId])).toEqual([
      ['a', 'abcdefghijk'], ['b', 'abcdefghijk']
    ]);
    expect(component.items[0].position).toBe(2);
    expect(component.itemCollection.isComplete).toBeTrue();
  });

  it('stops a token cycle without marking the known items complete', async () => {
    service.items.and.resolveTo(page([item('a')], 'cycle'));
    await component.openRoute(playlist.playlistId);
    service.items.and.resolveTo(page([item('b')], 'cycle'));
    await component.moreItems();
    await component.moreItems();
    expect(service.items).toHaveBeenCalledTimes(2);
    expect(component.items.length).toBe(2);
    expect(component.itemCollection.isComplete).toBeFalse();
    expect(component.itemCollection.paginationIssue).toBeTrue();
  });

  it('reports a terminal shortfall even when the provider does not report a next page', async () => {
    service.items.and.resolveTo(page([item('a')], null, 2, false));
    await component.openRoute(playlist.playlistId);
    expect(component.itemCollection.isComplete).toBeFalse();
    expect(component.itemCollection.paginationIssue).toBeTrue();
  });

  it('removes only the selected occurrence of a repeated video', async () => {
    spyOn(window, 'confirm').and.returnValue(true);
    component.itemCollection.apply(page([item('first'), item('second')]), '');
    service.remove.and.resolveTo(undefined);
    service.items.and.resolveTo(page([item('first')]));
    await component.remove(component.items[1]);
    expect(service.remove).toHaveBeenCalledOnceWith('PL-test', 'second');
    expect(component.items.map(row => row.playlistItemId)).toEqual(['first']);
    expect(component.notice).toBe('Video removed.');
  });

  it('ignores a pending item response after the previous selection is cleared', async () => {
    let finish: (result: ManagedPage<ManagedPlaylistItem>) => void = () => {};
    service.items.and.returnValue(new Promise(resolve => finish = resolve));
    const pending = component.openRoute(playlist.playlistId);
    const next = { ...playlist, playlistId: 'PL-other' };
    service.playlist.and.resolveTo(next);
    service.items.and.callFake(async id => page([{ ...item('new selection'), playlistId: id }]));
    await component.openRoute(next.playlistId);
    finish(page([item('old selection')]));
    await pending;
    expect(component.items.map(row => row.playlistItemId)).toEqual(['new selection']);
    expect(component.busy).toBeFalse();
  });

  it('saves metadata without discarding loaded items or reloading the video page', async () => {
    const updated = { ...playlist, title: 'Renamed' };
    service.save.and.resolveTo(updated);
    expect(await component.saveMetadata({ title: 'Renamed', description: '', privacyStatus: 'private' }, playlist.playlistId)).toBeTrue();
    expect(component.selected).toEqual(updated);
    expect(component.playlists).toEqual([updated]);
    expect(component.items).toEqual([item('old')]);
    expect(service.items).not.toHaveBeenCalled();
  });

  it('adds a newly created playlist and clears a filter that would hide it', async () => {
    const created = { ...playlist, playlistId: 'PL-created', title: 'New playlist' };
    service.save.and.resolveTo(created);
    component.filter = 'different';
    expect(await component.saveMetadata({ title: 'New playlist', description: '', privacyStatus: 'private' })).toBeTrue();
    expect(component.playlists[0].playlistId).toBe(created.playlistId);
    expect(component.filter).toBe('');
    await component.openRoute(created.playlistId);
    expect(component.selected?.playlistId).toBe(created.playlistId);
    expect(component.itemCollection.isComplete).toBeTrue();
    expect(service.items).not.toHaveBeenCalled();
  });

  it('blocks route changes before discarding an unsaved video input', () => {
    component.videoInput = 'abcdefghijk';
    spyOn(window, 'confirm').and.returnValue(false);
    expect(component.canLeave()).toBeFalse();
    expect(component.videoInput).toBe('abcdefghijk');
  });

  it('clears only the deleted playlist and its videos after a confirmed response', async () => {
    const other = { ...playlist, playlistId: 'PL-other' };
    component.playlistCollection.upsert(other);
    service.deletePlaylist.and.resolveTo(undefined);
    expect(await component.removePlaylist(playlist.playlistId)).toBeTrue();
    expect(component.selected).toBeUndefined();
    expect(component.items).toEqual([]);
    expect(component.playlists).toEqual([other]);
    expect(component.notice).toBe('Playlist deleted.');
    expect(service.playlists).not.toHaveBeenCalled();
  });

  it('keeps a definitively rejected playlist selected', async () => {
    service.deletePlaylist.and.rejectWith(new HttpErrorResponse({ status: 403 }));
    expect(await component.removePlaylist(playlist.playlistId)).toBeFalse();
    expect(component.selected).toEqual(playlist);
    expect(component.items.length).toBe(1);
    expect(component.needsRefresh).toBeFalse();
  });

  it('requires verification before another deletion attempt and never repeats the request', async () => {
    service.deletePlaylist.and.rejectWith(new HttpErrorResponse({ status: 502, error: {
      code: 'youtube_write_uncertain', title: 'Check before retrying.', reference: 'test-ref'
    } }));
    await component.removePlaylist(playlist.playlistId);
    await component.removePlaylist(playlist.playlistId);
    expect(component.selected).toEqual(playlist);
    expect(component.error).toContain('test-ref');
    expect(component.needsRefresh).toBeTrue();
    service.playlist.and.resolveTo(playlist);
    await component.refreshAfterError();
    expect(component.needsRefresh).toBeFalse();
    expect(component.notice).toContain('still accessible');
    expect(service.deletePlaylist).toHaveBeenCalledTimes(1);
  });

  it('uses a single metadata lookup for a direct link outside the loaded pages', async () => {
    const unlisted = { ...playlist, playlistId: 'PL-deep' };
    service.playlist.and.resolveTo(unlisted);
    service.items.and.resolveTo(page([]));
    await component.openRoute(unlisted.playlistId);
    expect(component.selected?.playlistId).toBe(unlisted.playlistId);
    expect(service.playlist).toHaveBeenCalledOnceWith(unlisted.playlistId);
    expect(service.playlists).not.toHaveBeenCalled();
  });

  it('keeps navigation available when a direct playlist link is inaccessible', async () => {
    service.playlist.and.rejectWith(new HttpErrorResponse({ status: 404, error: {
      title: 'Playlist not found.', code: 'not_found', reference: 'ref'
    } }));
    await component.openRoute('PL-missing');
    expect(component.selected).toBeUndefined();
    expect(component.selectionError).toContain('Playlist not found. Reference ref.');
    expect(component.playlists).toEqual([playlist]);
    expect(service.items).not.toHaveBeenCalled();
  });

  it('ignores a metadata response from before an account change', async () => {
    let finish!: (result: ManagedPlaylist) => void;
    service.playlist.and.returnValue(new Promise(resolve => finish = resolve));
    const pending = component.openRoute('PL-deep');
    session = { userName: 'second account' };
    finish({ ...playlist, playlistId: 'PL-deep' });
    await pending;
    expect(component.selected).toBeUndefined();
    expect(service.items).not.toHaveBeenCalled();
  });

  it('restores a bounded panel width and rejects malformed preferences', () => {
    expect(readPanelWidth(null)).toBe(300);
    expect(readPanelWidth('320px')).toBe(300);
    expect(readPanelWidth('999')).toBe(400);
    expect(readPanelWidth('90')).toBe(240);
    expect(clampPanelWidth(400, 295)).toBe(295);
  });
});