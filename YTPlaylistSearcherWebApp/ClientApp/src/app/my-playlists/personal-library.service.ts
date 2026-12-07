import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { AuthGuard, BrowserSession } from '../AuthGuard';
import { apiError } from '../services/api-error';
import { ConnectionStateService } from '../services/connection-state.service';
import { ManagedCollection, ManagedPlaylist, ManagedPlaylistItem } from '../services/managed-playlist';
import { YouTubeService } from '../services/youtube.service';

export const libraryBudget = 240;
const concurrency = 2;
const authorizationErrors = new Set(['authentication_required', 'youtube_connection_required', 'youtube_grant_invalid', 'youtube_channel_not_found']);
const stopErrors = new Set(['youtube_quota_exceeded', 'rate_limited', 'youtube_api_disabled']);

export type LibraryPhase = 'idle' | 'loading' | 'complete' | 'partial' | 'cancelled' | 'failed' | 'limited' | 'stale' | 'authorization';

export class LibraryScan {
  readonly playlists = new ManagedCollection<ManagedPlaylist>(playlist => playlist.playlistId);
  readonly contents = new Map<string, ManagedCollection<ManagedPlaylistItem>>();
  readonly failures = new Map<string, string>();
  units = 0;
  limited = false;
  error = '';

  itemsFor(id: string) {
    let items = this.contents.get(id);
    if (!items) {
      items = new ManagedCollection<ManagedPlaylistItem>(item => item.playlistItemId);
      this.contents.set(id, items);
    }
    return items;
  }
}

@Injectable({providedIn: 'root'})
export class PersonalLibraryService {
  private readonly auth = inject(AuthGuard);
  private readonly connection = inject(ConnectionStateService);
  private readonly youtube = inject(YouTubeService);
  private readonly record = signal<{session: BrowserSession; phase: LibraryPhase; scan: LibraryScan;
    displayed: LibraryScan; error: string; completedAt?: Date} | null>(null);
  readonly state = computed(() => {
    const record = this.record();
    const connection = this.connection.state();
    return record?.session === this.auth.session() &&
      !(connection.kind === 'ready' && (!connection.status.connected || !connection.status.enabled)) ? record : null;
  });
  private controller?: AbortController;
  private seed?: {session: BrowserSession; id: string; items: ManagedPlaylistItem[]};

  constructor() {
    let exportRevision = this.youtube.queueExportRevision?.() ?? 0;
    effect(() => {
      const latest = this.youtube.queueExportRevision?.() ?? 0;
      if (latest !== exportRevision) {
        exportRevision = latest;
        untracked(() => this.invalidate());
      }
    });
    effect(() => {
      const session = this.auth.session();
      const record = this.record();
      const state = this.connection.state();
      const disconnected = state.kind === 'ready' && (!state.status.connected || !state.status.enabled);
      if ((record && record.session !== session) || disconnected) this.clear();
      if (this.seed && (this.seed.session !== session || disconnected)) this.seed = undefined;
    });
  }

  rememberComplete(id: string, items: readonly ManagedPlaylistItem[]) {
    const session = this.auth.session();
    if (session && items.length <= 6000) this.seed = {session, id, items: [...items]};
  }

  invalidate() {
    this.seed = undefined;
    const record = this.state();
    if (!record) return;
    this.controller?.abort();
    this.controller = undefined;
    this.record.set({...record, phase: 'stale', error: ''});
  }

  authorizationLost() {
    this.clear();
    const session = this.auth.session();
    if (session) {
      const scan = new LibraryScan();
      this.record.set({session, scan, displayed: scan, phase: 'authorization', error: 'Reconnect YouTube to load your library.'});
    }
  }

  private clear() {
    this.controller?.abort();
    this.controller = undefined;
    this.seed = undefined;
    if (this.record()) this.record.set(null);
  }

  stop() {
    const record = this.state();
    if (!this.controller || !record) return;
    this.controller.abort();
    this.controller = undefined;
    this.record.set({...record, phase: 'cancelled'});
  }

  async load(refresh = false) {
    const session = this.auth.session();
    const connection = this.connection.state();
    if (!session || this.controller || connection.kind !== 'ready' || !connection.status.connected || !connection.status.enabled) return;
    const previous = this.state();
    if (!refresh && (previous?.phase === 'stale' || previous?.phase === 'complete' || previous?.phase === 'limited' ||
        previous?.phase === 'authorization')) return;
    const scan = !refresh && previous ? previous.scan : new LibraryScan();
    const displayed = previous?.displayed ?? scan;
    const controller = new AbortController();
    this.controller = controller;
    scan.error = '';
    const current = () => this.controller === controller && this.auth.session() === session && this.state()?.session === session;
    const publish = (phase: LibraryPhase, error = scan.error, complete = false) => {
      this.record.set({session, phase, scan, displayed: complete ? scan : displayed, error,
        completedAt: complete ? new Date() : previous?.completedAt});
    };
    const reserve = (units: number) => {
      if (!current() || controller.signal.aborted) return false;
      if (scan.units + units > libraryBudget) {
        scan.limited = true;
        return false;
      }
      scan.units += units;
      return true;
    };
    const fail = (error: unknown, id?: string) => {
      if (!current() || controller.signal.aborted) return;
      const failure = apiError(error);
      if (authorizationErrors.has(failure.code ?? '')) {
        this.authorizationLost();
        return;
      }
      if (!id || stopErrors.has(failure.code ?? '')) scan.error = failure.message;
      if (id) scan.failures.set(id, failure.message);
      if (stopErrors.has(failure.code ?? '')) controller.abort();
    };
    publish('loading', '');
    try {
      if (scan.playlists.paginationIssue) scan.playlists.reset();
      let token = scan.playlists.nextPageToken ?? '';
      while (!scan.playlists.isComplete && !scan.playlists.paginationIssue && reserve(1)) {
        const page = await this.youtube.playlists(token, controller.signal);
        if (!current() || controller.signal.aborted) return;
        scan.playlists.apply(page, token);
        publish('loading');
        if (!scan.playlists.nextPageToken) break;
        token = scan.playlists.nextPageToken;
      }
      if (scan.playlists.paginationIssue || (!scan.playlists.isComplete && !scan.limited)) {
        scan.error = 'YouTube did not return a complete owned playlist list.';
      }
      const seed = !refresh && this.seed?.session === session ? this.seed : undefined;
      if (seed && scan.playlists.items.some(playlist => playlist.playlistId === seed.id) && !scan.contents.has(seed.id)) {
        scan.itemsFor(seed.id).apply({items: seed.items, nextPageToken: null,
          totalCount: seed.items.length, hasMore: false, isComplete: true}, '');
      }
      const pending = scan.playlists.items.filter(playlist => !scan.contents.get(playlist.playlistId)?.isComplete);
      let cursor = 0;
      const worker = async () => {
        while (current() && !controller.signal.aborted && !scan.limited && cursor < pending.length) {
          const id = pending[cursor++].playlistId;
          const items = scan.itemsFor(id);
          if (items.paginationIssue) scan.contents.set(id, new ManagedCollection(item => item.playlistItemId));
          const collection = scan.itemsFor(id);
          scan.failures.delete(id);
          let pageToken = collection.nextPageToken ?? '';
          while (reserve(3)) {
            try {
              const page = await this.youtube.items(id, pageToken, controller.signal);
              if (!current() || controller.signal.aborted) return;
              collection.apply(page, pageToken);
              if (!collection.nextPageToken && !collection.isComplete) {
                scan.failures.set(id, 'YouTube did not return all playlist items.');
              }
              publish('loading');
              if (!collection.nextPageToken) break;
              pageToken = collection.nextPageToken;
            } catch (error) {
              fail(error, id);
              break;
            }
          }
        }
      };
      await Promise.all(Array.from({length: concurrency}, worker));
    } catch (error) {
      fail(error);
    } finally {
      if (current()) {
        const complete = scan.playlists.isComplete && scan.playlists.items.every(p => scan.contents.get(p.playlistId)?.isComplete);
        const phase = complete ? 'complete' : scan.limited ? 'limited' :
          scan.contents.size ? 'partial' : 'failed';
        publish(phase, scan.error, complete);
        this.controller = undefined;
      }
    }
  }
}
