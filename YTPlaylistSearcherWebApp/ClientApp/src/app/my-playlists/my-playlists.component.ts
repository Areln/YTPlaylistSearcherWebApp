import { PlaybackService } from '../playback/playback.service';
import { PersonalLibraryService } from './personal-library.service';
import { defaultVideoCriteria, hasVideoCriteria, invalidVideoRange, VideoCriteria, videoResults } from './managed-video-view';
import { ManagedVideoDialogComponent, ManagedVideoDialogData } from './managed-video-dialog.component';
import { loadedVideoCount } from './managed-video';

import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, effect, HostListener, Injector, OnDestroy, OnInit, ElementRef, ViewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthGuard, BrowserSession } from '../AuthGuard';
import { apiError } from '../services/api-error';
import { ConnectionStateService, connectionNotice } from '../services/connection-state.service';
import { ManagedCollection, ManagedPlaylist, ManagedPlaylistItem, managedContinuationLimit } from '../services/managed-playlist';
import { PlaylistEdit, YouTubeService } from '../services/youtube.service';
import { clampPanelWidth, readPanelWidth } from './playlist-panel-width';

import { DeleteDialogData, MetadataDialogData, PlaylistDeleteDialog, PlaylistMetadataDialog } from './playlist-dialogs';
const widthKey = 'ytps.playlist-panel-width';
const collapsedKey = 'ytps.playlist-panel-collapsed';

@Component({
  standalone: false,
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-my-playlists',
  templateUrl: './my-playlists.component.html',
  styleUrls: ['./my-playlists.component.css']
})
export class MyPlaylistsComponent implements OnInit, OnDestroy {
  private destroyed = false;
  private session?: BrowserSession | null;
  private selectionVersion = 0;
  get queueReadingSelection() {
    return this.playback?.queue.phase() === 'loading' && this.playback.queue.playlist()?.playlistId === this.selected?.playlistId;
  }

  startPlaylistPlayback(shuffle: boolean, itemId?: string) {
    const playlist = this.selected;
    if (!playlist || this.loadingItems || this.busy || this.needsRefresh) return;
    this.stopCompletion('cancelled');
    this.playback?.startPlaylist(playlist, this.itemCollection.fork(), shuffle, itemId);
  }

  private completing?: AbortController;
  private completionPages = 0;
  private resultCache?: { items: ManagedPlaylistItem[]; criteria: VideoCriteria; results: ManagedPlaylistItem[] };
  criteria: VideoCriteria = {...defaultVideoCriteria};
  completion: 'idle' | 'loading' | 'failed' | 'cancelled' | 'limited' = 'idle';
  snapshotStale = false;
  get activeVideoCriteria() { return hasVideoCriteria(this.criteria); }
  get validVideoCriteria() { return !invalidVideoRange(this.criteria); }
  get videoViewComplete() { return this.itemCollection.isComplete && !this.snapshotStale; }
  get visibleVideos() {
    if (this.resultCache?.items !== this.items || this.resultCache.criteria !== this.criteria) {
      this.resultCache = { items: this.items, criteria: this.criteria, results: videoResults(this.items, this.criteria) };
    }
    return this.resultCache.results;
  }

  changeVideoCriteria(criteria: VideoCriteria) {
    this.criteria = criteria;
    if (!this.activeVideoCriteria) this.stopCompletion('idle');
    else if (this.completion === 'idle') void this.completeVideoView();
  }

  cancelVideoCompletion() { this.stopCompletion('cancelled'); }

  private stopCompletion(state: typeof this.completion) {
    this.completing?.abort();
    this.completing = undefined;
    this.completion = state;
  }

  private resetVideoView() {
    this.stopCompletion('idle');
    this.criteria = {...defaultVideoCriteria};
    this.snapshotStale = false;
    this.completionPages = 0;
    this.resultCache = undefined;
  }

  async completeVideoView() {
    const id = this.selected?.playlistId;
    if (!id || !this.isCurrent() || !this.activeVideoCriteria || !this.validVideoCriteria || this.completing || this.queueReadingSelection ||
        this.busy || this.loadingItems || this.snapshotStale || this.videoViewComplete || this.recovery) return;
    const controller = new AbortController();
    const version = this.selectionVersion;
    this.completing = controller;
    this.completion = 'loading';
    this.itemsError = '';
    try {
      while (this.itemCollection.nextPageToken && this.completionPages < managedContinuationLimit) {
        await this.loadItems(id, this.itemCollection.nextPageToken, controller.signal);
        if (controller.signal.aborted || !this.isCurrent(version)) return;
        this.completionPages++;
      }
      this.completion = this.videoViewComplete ? 'idle' : this.itemCollection.nextPageToken ? 'limited' : 'failed';
    } catch (error) {
      if (!controller.signal.aborted && this.isCurrent(version)) {
        this.itemsError = this.recordFailure(error).message;
        this.completion = 'failed';
      }
    } finally {
      if (this.completing === controller) this.completing = undefined;
    }
  }

  async retryVideoCompletion() {
    if (this.itemCollection.nextPageToken) await this.completeVideoView();
    else {
      this.completion = 'idle';
      await this.retryItems();
    }
  }
  private initializedList = false;
  private exportRefreshPending = false;
  private refreshPlaylistList = false;
  private resizeStart?: { x: number; width: number; max: number; pointerId: number };
  private resizeObserver?: ResizeObserver;
  private newPlaylistId?: string;
  private dataVersion = 0;
  private routeId?: string;
  private focusAfterRoute = false;
  private focusDetails = false;

  readonly connectionNotice = connectionNotice;
  readonly playlistCollection = new ManagedCollection<ManagedPlaylist>(playlist => playlist.playlistId);
  readonly itemCollection = new ManagedCollection<ManagedPlaylistItem>(item => item.playlistItemId);
  get playlists() { return this.playlistCollection.items; }
  get items() { return this.itemCollection.items; }

  selected?: ManagedPlaylist;
  selectionId?: string;
  loadingList = false;
  loadingItems = false;
  loadingSelection = false;
  listError = '';
  selectionError = '';
  itemsError = '';
  error = '';
  notice = '';
  callback: string | null = null;
  recovery: 'connect' | 'reconnect' | null = null;
  private activeDialog?: MatDialogRef<PlaylistMetadataDialog | PlaylistDeleteDialog | ManagedVideoDialogComponent>;
  private pendingDeletionId?: string;
  private confirmedMetadataWrite = false;
  busy = false;
  needsRefresh = false;
  filter = '';
  panelWidth = readPanelWidth(this.preference(widthKey));
  collapsed = this.preference(collapsedKey) === 'true';
  get videoCountLabel() {
    const collection = this.itemCollection;
    return this.snapshotStale ? this.items.length + ' previously loaded videos' :
      loadedVideoCount(this.items.length, collection.totalCount ?? this.selected?.videoCount ?? null,
        collection.isComplete, !!collection.nextPageToken);
  }

  constructor(private youtube: YouTubeService, private route: ActivatedRoute,
    readonly connections: ConnectionStateService, private router: Router,
    private auth: AuthGuard, private injector: Injector, private destroyRef: DestroyRef, private dialog: MatDialog, private library?: PersonalLibraryService, private playback?: PlaybackService) {}

  panelMaximum = 400;
  get effectivePanelWidth() { return clampPanelWidth(this.panelWidth, this.panelMaximum); }

  @ViewChild('work') set workspace(ref: ElementRef<HTMLElement> | undefined) {
    this.resizeObserver?.disconnect();
    if (!ref) return;
    this.resizeObserver = new ResizeObserver(([entry]) => {
      this.panelMaximum = clampPanelWidth(entry.contentRect.width - 440);
    });
    this.resizeObserver.observe(ref.nativeElement);
  }

  ngOnInit() {
    this.session = this.auth.session();
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(params => this.callback = params.get('google'));
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(params => {
      this.routeId = params.get('playlistId') ?? undefined;
      if (this.connections.state().kind === 'ready' && this.initializedList) void this.openRoute(this.routeId);
    });
    effect(() => {
      const session = this.auth.session();
      const connection = this.connections.state();
      if (session !== this.session) {
        this.clearManagedData();
        this.session = session;
        if (session) {
          void this.router.navigate(['/my-playlists'], { replaceUrl: true })
            .then(async () => {
              if (this.isCurrent(undefined, session)) await this.reloadConnection();
            });
        }
      } else if (connection.kind === 'ready' && !connection.status.connected) {
        this.clearManagedData();
      }
    }, { injector: this.injector });
    void this.reloadConnection();
    let revision = this.youtube.queueExportRevision?.() ?? 0;
    effect(() => {
      const latest = this.youtube.queueExportRevision?.() ?? 0;
      if (latest !== revision) {
        revision = latest;
        if (this.initializedList && this.isCurrent()) {
          if (this.loadingList) this.exportRefreshPending = true;
          else void this.reloadPlaylists();
        }
      }
    }, {injector: this.injector});
  }

  ngOnDestroy() {
    if (this.selected && this.isCurrent() && this.videoViewComplete && !this.needsRefresh)
      this.library?.rememberComplete(this.selected.playlistId, this.items);
    this.destroyed = true;
    this.resizeObserver?.disconnect();
    this.clearManagedData();
  }

  @HostListener('window:beforeunload', ['$event'])
  protectDraft(event: BeforeUnloadEvent) {
    const modal = this.activeDialog?.componentInstance;
    if (this.busy || (modal instanceof PlaylistMetadataDialog && modal.changed) ||
        (modal instanceof ManagedVideoDialogComponent && !!modal.input.trim())) event.preventDefault();
  }

  canLeave(stayingInWorkspace = true) {
    // Session expiry and logout must always be able to leave the private workspace.
    if (this.auth.session() !== this.session) return true;
    if (this.activeDialog || this.busy || (stayingInWorkspace && this.needsRefresh && !this.recovery)) return false;
    return true;
  }

  async reloadConnection(force = false) {
    const session = this.session;
    await this.connections.load(force);
    if (!this.isCurrent(undefined, session)) return;
    const state = this.connections.state();
    if (state.kind !== 'ready' || !state.status.enabled || !state.status.connected) return;
    this.initializedList = true;
    await this.loadPlaylists();
    if (this.isCurrent(undefined, session) && !this.recovery && this.routeId !== this.selectionId) await this.openRoute(this.routeId);
  }

  connect() {
    this.callback = null;
    const recovery = this.recovery;
    return this.run(() => this.connections.authorize('youtube', 'playlists'), undefined, recovery);
  }

  private clearManagedData() {
    this.exportRefreshPending = false;
    this.selectionVersion++;
    this.resetVideoView();
    this.initializedList = false;
    this.dataVersion++;
    this.activeDialog?.close();
    this.activeDialog = undefined;
    this.pendingDeletionId = undefined;
    this.confirmedMetadataWrite = false;
    this.newPlaylistId = undefined;
    this.playlistCollection.reset();
    this.itemCollection.reset();
    this.selected = undefined;
    this.selectionId = undefined;
    this.loadingList = this.loadingSelection = this.loadingItems = false;
    this.needsRefresh = this.busy = false;
    this.recovery = null;
    this.notice = this.error = this.listError = this.itemsError = this.selectionError = this.filter = '';
  }

  private isCurrent(version?: number, session = this.session) {
    return !this.destroyed && this.auth.session() === session && this.session === session &&
      (version === undefined || version === this.selectionVersion);
  }

  morePlaylists() {
    const token = this.playlistCollection.nextPageToken;
    return token ? this.loadPlaylists(token) : undefined;
  }

  reloadPlaylists() { return this.loadPlaylists(); }

  private async loadPlaylists(page = '', throwOnError = false) {
    if (this.loadingList || !this.isCurrent()) return;
    const session = this.session;
    const dataVersion = this.dataVersion;
    this.loadingList = true;
    this.listError = '';
    try {
      const result = await this.youtube.playlists(page);
      if (this.isCurrent(undefined, session) && dataVersion === this.dataVersion) this.playlistCollection.apply(result, page);
    } catch (error) {
      if (!this.isCurrent(undefined, session) || dataVersion !== this.dataVersion) return;
      if (throwOnError) throw error;
      this.listError = this.recordFailure(error).message;
    } finally {
      if (this.isCurrent(undefined, session) && dataVersion === this.dataVersion) {
        this.loadingList = false;
        if (this.exportRefreshPending) {
          this.exportRefreshPending = false;
          void this.reloadPlaylists();
        }
      }
    }
  }

  async navigateSelection(id?: string) {
    if (this.busy || this.needsRefresh || id === this.selectionId) return;
    this.focusAfterRoute = true;
    this.focusDetails = !!id;
    const navigated = await this.router.navigate(id ? ['/my-playlists', id] : ['/my-playlists']);
    if (!navigated) this.focusAfterRoute = false;
  }

  async openRoute(id?: string) {
    if (id === this.selectionId && !this.selectionError) return;
    const version = ++this.selectionVersion;
    this.resetVideoView();
    this.selected = undefined;
    this.selectionId = id;
    this.selectionError = this.itemsError = '';
    if (!this.needsRefresh) this.error = '';
    this.itemCollection.reset();
    this.loadingItems = false;
    this.loadingSelection = !!id;
    if (this.focusAfterRoute) {
      this.focusAfterRoute = false;
      this.focusControl(this.focusDetails ? 'managed-title' : 'playlist-filter');
    }
    if (!id) return;
    try {
      const playlist = this.playlists.find(row => row.playlistId === id) ?? await this.youtube.playlist(id);
      if (!this.isCurrent(version)) return;
      this.selected = playlist;
      if (id === this.newPlaylistId) {
        this.newPlaylistId = undefined;
        this.itemCollection.apply({ items: [], hasMore: false, isComplete: true, nextPageToken: null, totalCount: 0 }, '');
      } else {
        await this.retryItems();
      }
    } catch (error) {
      if (this.isCurrent(version)) this.selectionError = this.recordFailure(error).message;
    } finally {
      if (this.isCurrent(version)) this.loadingSelection = false;
    }
  }

  create() { this.openMetadataDialog(); }

  edit(playlist: ManagedPlaylist) { this.openMetadataDialog(playlist); }

  private openMetadataDialog(playlist?: ManagedPlaylist) {
    if (this.activeDialog || this.busy || this.loadingList || this.needsRefresh) return;
    this.error = '';
    const version = this.selectionVersion;
    const data: MetadataDialogData = {
      playlist,
      error: () => this.error,
      needsRefresh: () => this.needsRefresh,
      save: input => this.saveMetadata(input, playlist?.playlistId),
      verify: async () => {
        const confirmed = this.confirmedMetadataWrite;
        await this.refreshAfterError();
        return confirmed && !this.needsRefresh && !this.error;
      }
    };
    const ref = this.dialog.open(PlaylistMetadataDialog, {
      data, disableClose: true, autoFocus: '#managed-edit-title', ariaDescribedBy: 'playlist-dialog-description',
      width: '34rem', maxWidth: 'calc(100vw - 2rem)'
    });
    this.activeDialog = ref;
    ref.afterClosed().subscribe(saved => {
      if (this.activeDialog === ref) this.activeDialog = undefined;
      if (saved && this.isCurrent(version) && !playlist && this.newPlaylistId)
        void this.navigateSelection(this.newPlaylistId);
    });
  }

  startAdd() {
    const playlist = this.selected;
    if (!playlist || this.busy || this.loadingItems || this.loadingList || this.needsRefresh) return;
    const id = playlist.playlistId;
    this.openVideoDialog({
      mode: 'add', playlistTitle: playlist.title ?? 'Untitled playlist',
      ...this.videoDialogActions(),
      save: videoId => this.addVideo(id, videoId)
    }, document.getElementById('managed-add') ?? undefined);
  }

  videoDetails(item: ManagedPlaylistItem, trigger: HTMLElement) {
    this.openVideoDialog({ mode: 'details', item, playbackSource: this.selected?.title ?? 'My Playlists' }, trigger);
  }

  confirmRemove(item: ManagedPlaylistItem, trigger: HTMLElement) {
    const playlist = this.selected;
    if (!playlist || !item.hasRemovalIdentity || item.playlistId !== playlist.playlistId ||
        this.busy || this.loadingList || this.loadingItems || this.needsRefresh) return;
    this.openVideoDialog({
      mode: 'remove', item, playlistTitle: playlist.title ?? 'Untitled playlist',
      ...this.videoDialogActions(), save: () => this.remove(item)
    }, trigger);
  }

  private videoDialogActions() {
    this.error = '';
    return { error: () => this.error, needsRefresh: () => this.needsRefresh, verify: () => this.refreshAfterError() };
  }

  private openVideoDialog(data: ManagedVideoDialogData, trigger?: HTMLElement) {
    if (this.activeDialog || !this.isCurrent()) return;
    const version = this.selectionVersion;
    const ref = this.dialog.open(ManagedVideoDialogComponent, {
      data, disableClose: true, restoreFocus: false,
      autoFocus: data.mode === 'add' ? '#managed-video-url' : data.mode === 'details' ? 'dialog' : 'first-tabbable',
      ariaDescribedBy: 'managed-video-description', width: data.mode === 'details' ? '42rem' : '32rem',
      maxWidth: 'calc(100vw - 2rem)'
    });
    this.activeDialog = ref;
    ref.afterClosed().subscribe(() => {
      if (this.activeDialog === ref) this.activeDialog = undefined;
      if (!this.isCurrent(version)) return;
      if (trigger?.isConnected && !this.needsRefresh) trigger.focus();
      else this.focusControl('managed-title');
    });
  }

  async saveMetadata(input: PlaylistEdit, id?: string) {
    if (this.loadingList || this.needsRefresh) return false;
    let saved = false;
    await this.run(async () => {
      const session = this.session;
      const dataVersion = this.dataVersion;
      const response = await this.youtube.save(input, id);
      if (!this.isCurrent(undefined, session) || dataVersion !== this.dataVersion) return;
      const previous = this.playlists.find(row => row.playlistId === response.playlistId) ?? this.selected;
      const playlist = { ...response, videoCount: response.videoCount ??
        (id && previous?.playlistId === response.playlistId ? previous.videoCount : id ? null : 0) };
      if (!id || this.playlists.some(row => row.playlistId === id)) this.playlistCollection.upsert(playlist);
      if (this.selected?.playlistId === playlist.playlistId) this.selected = playlist;
      if (!id) {
        this.newPlaylistId = playlist.playlistId;
        const title = playlist.title ?? 'Untitled playlist';
        if (!title.toLowerCase().includes(this.filter.trim().toLowerCase())) this.filter = '';
      }
      this.library?.invalidate();
      this.notice = id ? 'Playlist saved.' : 'Playlist created.';
      saved = true;
    }, 'playlist');
    return saved;
  }

  deletePlaylist(playlist: ManagedPlaylist) {
    if (this.activeDialog || this.busy || this.loadingList || this.loadingItems || this.needsRefresh) return;
    const version = this.selectionVersion;
    this.error = '';
    const data: DeleteDialogData = {
      playlist,
      error: () => this.error,
      needsRefresh: () => this.needsRefresh,
      remove: () => this.removePlaylist(playlist.playlistId),
      verify: () => this.verifyDeletion(playlist.playlistId)
    };
    const ref = this.dialog.open(PlaylistDeleteDialog, {
      data, disableClose: true, autoFocus: 'first-tabbable', restoreFocus: false,
      ariaDescribedBy: 'playlist-dialog-description', width: '30rem', maxWidth: 'calc(100vw - 2rem)'
    });
    this.activeDialog = ref;
    ref.afterClosed().subscribe(removed => {
      if (this.activeDialog === ref) this.activeDialog = undefined;
      if (!this.isCurrent(version)) return;
      if (removed) void this.returnAfterDeletion();
      else this.focusControl('playlist-actions');
    });
  }

  async removePlaylist(id: string) {
    if (this.needsRefresh || this.selected?.playlistId !== id) return false;
    const version = this.selectionVersion;
    let removed = false;
    await this.run(async () => {
      await this.youtube.deletePlaylist(id);
      if (!this.isCurrent(version)) return;
      this.clearDeletedPlaylist(id, 'Playlist deleted.');
      removed = true;
    }, 'delete');
    if (this.isCurrent(version) && this.needsRefresh) this.pendingDeletionId = id;
    return removed;
  }

  private async verifyDeletion(id: string) {
    const version = this.selectionVersion;
    let missing = false;
    await this.run(async () => {
      try {
        const playlist = await this.youtube.playlist(id);
        if (!this.isCurrent(version)) return;
        this.selected = playlist;
        this.notice = 'The playlist is still accessible. Review it before trying again.';
      } catch (error) {
        if (!this.isCurrent(version)) return;
        if (apiError(error).code !== 'not_found') throw error;
        this.clearDeletedPlaylist(id, 'The playlist is no longer accessible to this account.');
        missing = true;
      }
      this.pendingDeletionId = undefined;
      this.needsRefresh = false;
    });
    return missing;
  }

  private clearDeletedPlaylist(id: string, notice: string) {
    this.library?.invalidate();
    this.resetVideoView();
    this.playlistCollection.remove(id);
    this.itemCollection.reset();
    this.selected = undefined;
    this.notice = notice;
  }

  private async returnAfterDeletion() {
    this.focusAfterRoute = true;
    this.focusDetails = false;
    await this.router.navigate(['/my-playlists'], { replaceUrl: true });
  }

  refreshPlaylist(playlist: ManagedPlaylist) {
    this.library?.invalidate();
    this.stopCompletion('idle');
    return this.run(async () => {
      const version = this.selectionVersion;
      const fresh = await this.youtube.playlist(playlist.playlistId);
      if (!this.isCurrent(version)) return;
      this.selected = fresh;
      if (this.playlists.some(row => row.playlistId === fresh.playlistId)) this.playlistCollection.upsert(fresh);
      await this.loadItems(fresh.playlistId);
      if (this.isCurrent(version)) this.itemsError = '';
    });
  }

  youtubeLink(id: string) { return 'https://www.youtube.com/playlist?list=' + encodeURIComponent(id); }

  moreItems() {
    const token = this.itemCollection.nextPageToken;
    return token && !this.needsRefresh ? this.readItems(token) : undefined;
  }

  retryItems() { return this.readItems(); }

  private async readItems(page = '') {
    const id = this.selected?.playlistId;
    if (!id || this.busy || this.loadingItems || this.completing || (page && this.queueReadingSelection) || !this.isCurrent()) return;
    const version = this.selectionVersion;
    this.loadingItems = true;
    this.itemsError = '';
    try { await this.loadItems(id, page); }
    catch (error) {
      if (this.isCurrent(version)) this.itemsError = this.recordFailure(error).message;
    } finally {
      if (this.isCurrent(version)) {
        this.loadingItems = false;
        if (!this.itemsError && this.completion === 'idle') void this.completeVideoView();
      }
    }
  }

  async addVideo(playlistId: string, videoId: string) {
    if (this.selected?.playlistId !== playlistId || !videoId || this.needsRefresh) return false;
    let confirmed = false;
    await this.run(async () => {
      const version = this.selectionVersion;
      await this.youtube.add(playlistId, videoId);
      if (!this.isCurrent(version)) return;
      confirmed = true;
      await this.refreshAfterWrite(playlistId, 'Video added.');
    }, 'item');
    return confirmed;
  }

  async remove(item: ManagedPlaylistItem) {
    const playlist = this.selected;
    if (this.busy || this.needsRefresh || !playlist || !item.hasRemovalIdentity || item.playlistId !== playlist.playlistId) return false;
    let confirmed = false;
    await this.run(async () => {
      const version = this.selectionVersion;
      await this.youtube.remove(playlist.playlistId, item.playlistItemId);
      if (!this.isCurrent(version)) return;
      confirmed = true;
      this.itemCollection.remove(item.playlistItemId);
      await this.refreshAfterWrite(playlist.playlistId, 'Video removed.');
    }, 'item');
    return confirmed;
  }

  private async refreshAfterWrite(id: string, notice: string) {
    this.library?.invalidate();
    this.notice = notice;
    this.snapshotStale = true;
    const version = this.selectionVersion;
    try {
      await this.loadItems(id);
      if (this.isCurrent(version)) this.itemsError = '';
    } catch (error) {
      if (!this.isCurrent(version)) return;
      this.needsRefresh = true;
      this.refreshPlaylistList = false;
      this.error = 'The change was saved, but the list could not be refreshed. ' + this.recordFailure(error).message;
    }
  }

  async refreshAfterError() {
    if (this.loadingList || this.loadingItems) return;
    this.stopCompletion('idle');
    if (this.pendingDeletionId) {
      if (await this.verifyDeletion(this.pendingDeletionId)) await this.returnAfterDeletion();
      return;
    }
    return this.run(async () => {
      if (this.refreshPlaylistList) {
        await this.loadPlaylists('', true);
        const id = this.selected?.playlistId;
        if (id) {
          const version = this.selectionVersion;
          const playlist = this.playlists.find(row => row.playlistId === id) ?? await this.youtube.playlist(id);
          if (!this.isCurrent(version)) return;
          this.selected = playlist;
        }
          } else if (this.selected) {
        await this.loadItems(this.selected.playlistId);
        this.itemsError = '';
      }
      this.needsRefresh = false;
      this.confirmedMetadataWrite = false;
    });
  }

  private async loadItems(id: string, page = '', signal?: AbortSignal) {
    const version = this.selectionVersion;
    const result = await (signal ? this.youtube.items(id, page, signal) : this.youtube.items(id, page));
    if (signal?.aborted || !this.isCurrent(version) || this.selected?.playlistId !== id) return;
    this.itemCollection.apply(result, page);
    if (!page) {
      this.snapshotStale = false;
      this.completionPages = 0;
      this.completion = 'idle';
    }
    const count = this.itemCollection.totalCount ?? (this.itemCollection.isComplete ? this.items.length : null);
    if (count !== null && count !== this.selected.videoCount) {
      this.selected = { ...this.selected, videoCount: count };
      if (this.playlists.some(row => row.playlistId === id)) this.playlistCollection.upsert(this.selected);
    }
  }

  private recordFailure(error: unknown) {
    const failure = apiError(error);
    if (failure.code === 'youtube_connection_required') this.recovery = 'connect';
    if (failure.code === 'youtube_grant_invalid' || failure.code === 'youtube_channel_not_found') this.recovery = 'reconnect';
    if (this.recovery) this.library?.authorizationLost();
    return failure;
  }

  private async run(action: () => Promise<void>, write?: 'playlist' | 'item' | 'delete', recovery?: 'connect' | 'reconnect' | null) {
    if (this.busy || !this.isCurrent() || (write === 'item' && (this.loadingItems || this.loadingList))) return;
    const session = this.session;
    const dataVersion = this.dataVersion;
    if (this.completing && (write === 'item' || write === 'delete')) this.stopCompletion('cancelled');
    this.busy = true;
    this.error = '';
    if (write) this.notice = '';
    try { await action(); }
    catch (error) {
      if (!this.isCurrent(undefined, session) || dataVersion !== this.dataVersion) return;
      const failure = this.recordFailure(error);
      this.error = failure.message;
      this.recovery ??= recovery ?? null;
      const uncertain = failure.code === 'youtube_write_uncertain' || failure.code === 'network_error' ||
        (error instanceof HttpErrorResponse && error.status >= 500 && !failure.code);
      if (write && (uncertain || failure.code === 'youtube_write_confirmed')) {
        this.library?.invalidate();
        this.needsRefresh = true;
        if (write === 'item') this.snapshotStale = true;
        this.refreshPlaylistList = write === 'playlist';
        if (failure.code === 'youtube_write_confirmed') {
          this.confirmedMetadataWrite = write === 'playlist';
          this.notice = 'YouTube confirmed the change.';
        }
        if (uncertain && failure.code !== 'youtube_write_uncertain')
          this.error = 'The change may have been saved. Refresh before trying again.';
      }
    } finally {
      if (this.isCurrent(undefined, session) && dataVersion === this.dataVersion) {
        this.busy = false;
        if (!this.error && this.completion === 'idle') void this.completeVideoView();
      }
    }
  }

  togglePanel() {
    this.collapsed = !this.collapsed;
    this.storePreference(collapsedKey, String(this.collapsed));
    this.focusControl(this.collapsed ? 'show-playlist-panel' : 'hide-playlist-panel');
  }

  resizeWithKey(event: KeyboardEvent) {
    const max = this.panelMaximum;
    const current = this.effectivePanelWidth;
    const value = event.key === 'ArrowRight' ? current + 16 : event.key === 'ArrowLeft' ? current - 16 :
      event.key === 'Home' ? 240 : event.key === 'End' ? max : null;
    if (value === null) return;
    event.preventDefault();
    this.panelWidth = clampPanelWidth(value, max);
    this.storePreference(widthKey, String(this.panelWidth));
  }

  startResize(event: PointerEvent, handle: HTMLElement) {
    if (event.button !== 0) return;
    handle.setPointerCapture(event.pointerId);
    this.resizeStart = { x: event.clientX, width: this.effectivePanelWidth, max: this.panelMaximum, pointerId: event.pointerId };
  }

  moveResize(event: PointerEvent) {
    const start = this.resizeStart;
    if (start?.pointerId !== event.pointerId) return;
    this.panelWidth = clampPanelWidth(start.width + event.clientX - start.x, start.max);
  }

  finishResize(event: PointerEvent) {
    if (this.resizeStart?.pointerId !== event.pointerId) return;
    this.resizeStart = undefined;
    this.storePreference(widthKey, String(this.panelWidth));
  }

  private focusControl(id: string) {
    requestAnimationFrame(() => {
      if (!this.destroyed) document.getElementById(id)?.focus();
    });
  }

  private preference(key: string) {
    try { return localStorage.getItem(key); }
    catch { return null; }
  }

  private storePreference(key: string, value: string) {
    try { localStorage.setItem(key, value); }
    catch { /* The current layout still works. */ }
  }
}
