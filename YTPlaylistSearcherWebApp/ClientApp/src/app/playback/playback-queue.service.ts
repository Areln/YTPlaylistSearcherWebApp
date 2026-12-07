import { computed, inject, Injectable, InjectionToken, signal } from '@angular/core';
import { apiError } from '../services/api-error';
import { ManagedCollection, ManagedPlaylist, ManagedPlaylistItem, managedContinuationLimit } from '../services/managed-playlist';
import { YouTubeService } from '../services/youtube.service';
import { videoThumbnail } from '../my-playlists/managed-video';
import { validVideoId } from './playback-eligibility.service';

export type RepeatMode = 'Off' | 'All' | 'One';
export type QueuePhase = 'loading' | 'complete' | 'incomplete' | 'cancelled' | 'limited';

export interface QueueEntry {
  key: string;
  id: string | null;
  title: string;
  channel?: string | null;
  thumbnail?: string;
  itemId?: string;
  source?: string | null;
  managed?: boolean;
  occurrence?: string;
  position?: number | null;
}

export const QUEUE_RANDOM = new InjectionToken<() => number>('Queue shuffle random', {factory: () => Math.random});

export function shuffleEntries<T>(source: readonly T[], random: () => number): T[] {
  const items = [...source];
  for (let index = items.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [items[index], items[other]] = [items[other], items[index]];
  }
  return items;
}

@Injectable({providedIn: 'root'})
export class PlaybackQueueService {
  private readonly youtube = inject(YouTubeService);
  private readonly random = inject(QUEUE_RANDOM);
  private controller?: AbortController;
  private collection?: ManagedCollection<ManagedPlaylistItem>;
  private additionalPages = 0;
  private readonly visited = new Set<string>();
  private shuffleRequested = false;
  private edited = false;
  private original: QueueEntry[] = [];
  private sequence = 0;
  private readonly removed = new Set<string>();
  private readonly appended = new Set<string>();
  private priority: string[] = [];
  readonly partialResults = signal(false);
  readonly playlist = signal<ManagedPlaylist | null>(null);
  readonly order = signal<QueueEntry[]>([]);
  readonly current = signal<string | null>(null);
  readonly currentPosition = computed(() => this.order().findIndex(row => row.key === this.current()) + 1);
  readonly phase = signal<QueuePhase>('complete');
  readonly error = signal('');
  readonly shuffled = signal(false);
  readonly repeat = signal<RepeatMode>('Off');
  readonly skipped = signal(new Set<string>());
  readonly shufflePending = signal(false);
  readonly status = signal('');

  clear() {
    this.controller?.abort();
    this.controller = undefined;
    this.collection = undefined;
    this.additionalPages = 0;
    this.visited.clear();
    this.edited = false;
    this.original = [];
    this.removed.clear();
    this.appended.clear();
    this.priority = [];
    this.partialResults.set(false);
    this.playlist.set(null);
    this.order.set([]);
    this.current.set(null);
    this.phase.set('complete');
    this.error.set('');
    this.repeat.set('Off');
    this.shuffled.set(false);
    this.shuffleRequested = false;
    this.shufflePending.set(false);
    this.skipped.set(new Set());
    this.status.set('');
  }

  createEntry(video: Omit<QueueEntry, 'key'>): QueueEntry {
    return {...video, key: 'manual:' + ++this.sequence};
  }

  snapshot(entries: QueueEntry[], shuffle: boolean, partial: boolean) {
    this.clear();
    this.original = [...entries];
    this.partialResults.set(partial);
    this.order.set(shuffle ? shuffleEntries(entries, this.random) : entries);
    this.shuffled.set(shuffle);
  }

  insert(entry: QueueEntry, next: boolean) {
    const rows = [...this.order()];
    if (next) {
      rows.splice(this.currentPosition(), 0, entry);
      this.priority.unshift(entry.key);
    } else {
      rows.push(entry);
      this.appended.add(entry.key);
    }
    this.edited = true;
    this.order.set(rows);
    this.status.set(next ? 'Added to play next.' : 'Added to queue.');
  }

  editable(key: string) {
    const index = this.order().findIndex(row => row.key === key);
    return index >= this.currentPosition() && index >= 0 && !this.visited.has(key);
  }

  move(key: string, target: number) {
    const rows = [...this.order()];
    const index = rows.findIndex(row => row.key === key);
    if (!this.editable(key) || !rows[target] || !this.editable(rows[target].key) || index === target) return;
    const [row] = rows.splice(index, 1);
    rows.splice(target, 0, row);
    this.edited = true;
    this.priority = [];
    this.order.set(rows);
    this.status.set('Queue entry moved.');
  }

  removeUpcoming(key: string) {
    if (!this.editable(key)) return;
    this.removed.add(key);
    this.priority = this.priority.filter(value => value !== key);
    this.edited = true;
    this.order.update(rows => rows.filter(row => row.key !== key));
    this.status.set('Removed from queue.');
  }

  clearUpcoming() {
    this.cancel();
    for (const row of this.order().slice(this.currentPosition())) this.removed.add(row.key);
    this.order.update(rows => rows.slice(0, this.currentPosition()));
    this.collection = undefined;
    this.shufflePending.set(false);
    this.phase.set('complete');
    this.edited = true;
    this.priority = [];
    this.error.set('');
    this.status.set('Upcoming queue cleared.');
  }

  hasPrivateEntries() { return !!this.playlist() || this.order().some(row => row.managed); }
  single(entry: QueueEntry) {
    this.clear();
    this.order.set([entry]);
    this.select(entry.key);
  }

  open(playlist: ManagedPlaylist, collection: ManagedCollection<ManagedPlaylistItem>, shuffle: boolean) {
    this.clear();
    this.playlist.set(playlist);
    this.collection = collection;
    this.additionalPages = collection.consumedPageCount;
    this.shuffleRequested = shuffle;
    this.shufflePending.set(shuffle && !collection.isComplete);
    this.phase.set(collection.isComplete ? 'complete' : 'loading');
    this.publish();
    if (shuffle && collection.isComplete) this.applyShuffle(true);
  }

  private publish() {
    if (!this.collection) return;
    const entries = this.collection.items.map((item, index) => ({item, index})).sort((a, b) =>
      (a.item.position ?? Infinity) - (b.item.position ?? Infinity) || a.index - b.index).map(({item}) => ({
      key: item.playlistItemId, itemId: item.playlistItemId, position: item.position, source: this.playlist()?.title,
      managed: true, occurrence: this.playlist()?.playlistId + ':' + item.playlistItemId,
      id: validVideoId(item.videoId) ? item.videoId : null, title: item.title ?? 'Video unavailable',
      channel: item.videoOwnerChannelTitle, thumbnail: videoThumbnail(item)
    }));
    this.original = entries;
    if (this.shuffled()) return;
    if (!this.edited) {
      this.order.set(entries);
      return;
    }
    const rows = [...this.order()];
    const known = new Set(rows.map(row => row.key));
    const additions = entries.filter(row => !known.has(row.key) && !this.removed.has(row.key));
    const tail = rows.findIndex((row, index) => index >= this.currentPosition() && this.appended.has(row.key));
    rows.splice(tail < 0 ? rows.length : tail, 0, ...additions);
    this.order.set(rows);
  }

  async retrieve(onProgress: () => void, onAuthorizationLost: () => void) {
    const playlist = this.playlist();
    const collection = this.collection;
    if (!playlist || !collection || this.controller || this.shuffled() || this.phase() === 'limited' || collection.isComplete) return;
    const controller = new AbortController();
    this.controller = controller;
    this.phase.set('loading');
    this.error.set('');
    const current = () => this.controller === controller && !controller.signal.aborted;
    try {
      // An invalid token chain cannot safely resume. Retain its entries until a new first page succeeds.
      if (!collection.nextPageToken && this.additionalPages < managedContinuationLimit) {
        this.additionalPages++;
        const first = await this.youtube.items(playlist.playlistId, '', controller.signal);
        if (!current()) return;
        collection.apply(first, '');
        this.publish();
        onProgress();
      }
      while (collection.nextPageToken && this.additionalPages < managedContinuationLimit) {
        const token = collection.nextPageToken;
        this.additionalPages++;
        const page = await this.youtube.items(playlist.playlistId, token, controller.signal);
        if (!current()) return;
        collection.apply(page, token);
        this.publish();
        onProgress();
      }
      this.phase.set(collection.isComplete ? 'complete' : this.additionalPages >= managedContinuationLimit ? 'limited' : 'incomplete');
      if (collection.isComplete && this.shuffleRequested) this.applyShuffle(true);
    } catch (error) {
      if (!current()) return;
      const problem = apiError(error);
      if (['authentication_required', 'youtube_grant_invalid', 'youtube_connection_required', 'youtube_channel_not_found'].includes(problem.code ?? '')) {
        onAuthorizationLost();
        return;
      }
      this.error.set(problem.message);
      this.phase.set('incomplete');
    } finally {
      if (current()) {
        this.controller = undefined;
        onProgress();
      }
    }
  }

  cancel() {
    this.controller?.abort();
    this.controller = undefined;
    if (this.phase() === 'loading') this.phase.set('cancelled');
  }

  select(key: string) {
    this.current.set(key);
    this.visited.add(key);
    this.status.set('');
  }

  fail(key: string) { this.skipped.update(previous => new Set([...previous, key])); }

  recover(key: string) {
    if (!this.skipped().has(key)) return;
    this.skipped.update(previous => new Set([...previous].filter(entry => entry !== key)));
  }

  applyShuffle(enabled: boolean) {
    if (enabled && this.phase() === 'loading') return;
    if (enabled && this.phase() !== 'complete') this.cancel();
    if (enabled) {
      const prior = this.order().filter(entry => this.visited.has(entry.key));
      const remaining = this.order().filter(entry => !this.visited.has(entry.key));
      const prioritized = remaining.filter(entry => this.priority.includes(entry.key));
      this.order.set([...prior, ...prioritized, ...shuffleEntries(remaining.filter(entry => !this.priority.includes(entry.key)), this.random)]);
    } else if (!this.edited && this.original.length) {
      const prior = this.order().filter(entry => this.visited.has(entry.key));
      this.order.set([...prior, ...this.original.filter(entry => !this.visited.has(entry.key))]);
    }
    this.shuffleRequested = false;
    this.shufflePending.set(false);
    this.shuffled.set(enabled);
  }

  candidate(direction: 1 | -1, wrap = false) {
    const rows = this.order();
    const current = rows.findIndex(entry => entry.key === this.current());
    const available = (entry: QueueEntry) => !!entry.id && !this.skipped().has(entry.key);
    const candidates = direction === 1 ? rows.slice(current + 1) : rows.slice(0, Math.max(0, current)).reverse();
    return candidates.find(available) ?? (wrap && direction === 1 && this.phase() === 'complete' ? rows.find(available) : undefined);
  }
}
