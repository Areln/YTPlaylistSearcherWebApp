import { HttpErrorResponse } from '@angular/common/http';
import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { AuthGuard, BrowserSession } from '../AuthGuard';
import { apiError } from '../services/api-error';
import { ConnectionStateService } from '../services/connection-state.service';
import { ManagedPlaylist } from '../services/managed-playlist';
import { PlaylistEdit, YouTubeService } from '../services/youtube.service';
import { validVideoId } from './playback-eligibility.service';
import { PlaybackQueueService } from './playback-queue.service';

export const queueExportLimit = 30;
export type ExportScope = 'entire' | 'current' | 'upcoming';

export function captureQueue(queue: PlaybackQueueService) {
  const entries = queue.order().map(entry => Object.freeze({...entry}));
  const current = entries.findIndex(entry => entry.key === queue.current());
  return Object.freeze({entries: Object.freeze(entries), current, partial: queue.phase() !== 'complete' || queue.partialResults()});
}

export type QueueSnapshot = ReturnType<typeof captureQueue>;

export function selectExport(snapshot: QueueSnapshot, scope: ExportScope, duplicates: boolean) {
  const entries = snapshot.entries.slice(scope === 'entire' ? 0 :
    scope === 'current' ? Math.max(0, snapshot.current) : snapshot.current + 1);
  const seen = new Set<string>();
  const ids: string[] = [];
  let excluded = 0;
  for (const entry of entries) {
    if (!entry.id || !validVideoId(entry.id)) { excluded++; continue; }
    if (duplicates || !seen.has(entry.id)) ids.push(entry.id);
    seen.add(entry.id);
  }
  return {ids, excluded, duplicatesOmitted: entries.length - excluded - ids.length};
}

type ExportPhase = 'creating' | 'adding' | 'complete' | 'partial' | 'cancelled' | 'failed';
interface ExportProgress {
  phase: ExportPhase;
  title: string;
  playlist?: ManagedPlaylist;
  total: number;
  inserted: number;
  failed: number;
  uncertain: number;
  creationUncertain?: boolean;
  verification?: 'reading' | 'checked';
  cancelling?: boolean;
  message?: string;
}

function uncertainWrite(error: unknown, code?: string) {
  return !code || ['network_error', 'youtube_write_confirmed', 'youtube_write_uncertain'].includes(code) ||
    error instanceof HttpErrorResponse && error.status >= 500 &&
      !['youtube_quota_exceeded', 'youtube_api_disabled', 'upstream_unavailable', 'youtube_unavailable'].includes(code);
}

export async function insertOrdered(
  entries: readonly string[],
  write: (position: number, videoId: string) => Promise<void>,
  canContinue: () => boolean,
  inserted: () => void
) {
  for (const [position, videoId] of entries.entries()) {
    if (!canContinue()) return;
    await write(position, videoId);
    inserted();
  }
}

@Injectable({providedIn: 'root'})
export class QueueExportService {
  private readonly auth = inject(AuthGuard);
  private readonly youtube = inject(YouTubeService);
  private readonly connections = inject(ConnectionStateService);
  private readonly result = signal<{session: BrowserSession; progress: ExportProgress} | null>(null);
  private job?: {session: BrowserSession; cancelled: boolean};
  readonly progress = computed(() => {
    const result = this.result();
    return result?.session === this.auth.session() ? result.progress : undefined;
  });
  readonly busy = computed(() => this.progress()?.phase === 'creating' || this.progress()?.phase === 'adding');

  constructor() {
    effect(() => {
      const session = this.auth.session();
      const connection = this.connections.state();
      untracked(() => {
        if (this.job && this.job.session !== session) {
          this.job.cancelled = true;
          this.job = undefined;
        }
        if (this.result()?.session !== session) this.result.set(null);
        if (connection.kind === 'ready' && !connection.status.connected) this.cancel();
      });
    });
  }

  cancel() {
    const job = this.job;
    const current = this.progress();
    if (!job || !current || !this.busy() || job.cancelled) return;
    job.cancelled = true;
    this.result.set({session: job.session, progress: {...current, cancelling: true}});
  }

  dismiss() {
    const progress = this.progress();
    if (!this.busy() && (!progress?.creationUncertain || progress.verification === 'checked')) this.result.set(null);
  }

  private refreshManagedPlaylists() {
    this.youtube.queueExportRevision.update(value => value + 1);
  }

  async verifyCreation() {
    const record = this.result();
    if (!record || !this.progress()?.creationUncertain || record.progress.verification === 'reading') return;
    const pending = {...record, progress: {...record.progress, verification: 'reading' as const}};
    this.result.set(pending);
    const current = () => this.result() === pending && this.auth.session() === record.session;
    try {
      await this.youtube.playlists();
      if (!current()) return;
      this.refreshManagedPlaylists();
      this.result.set({...record, progress: {...record.progress, verification: 'checked',
        message: 'The playlist list was refreshed. Check which playlist was created before starting another export.'}});
    } catch (error) {
      if (current()) this.result.set({...record, progress: {...record.progress,
        message: apiError(error, 'Could not refresh the playlist list. Try again before starting another export.').message}});
    }
  }

  async start(input: PlaylistEdit, ids: readonly string[], created: () => void) {
    const session = this.auth.session();
    const connection = this.connections.state();
    if (!session || connection.kind !== 'ready' || !connection.status.connected || this.busy() ||
        this.progress()?.creationUncertain || !ids.length || ids.length > queueExportLimit || ids.some(id => !validVideoId(id)))
      return false;
    const job = {session, cancelled: false};
    this.job = job;
    const entries = [...ids];
    let progress: ExportProgress = {phase: 'creating', title: input.title, total: entries.length, inserted: 0, failed: 0, uncertain: 0};
    const current = () => this.auth.session() === session && this.job === job;
    const update = (next: Partial<ExportProgress>) => {
      progress = {...progress, ...next};
      if (current()) this.result.set({session, progress: {...progress, cancelling: job.cancelled && (progress.phase === 'creating' || progress.phase === 'adding')}});
    };
    update({});
    try {
      const playlist = await this.youtube.createQueueExport(input);
      if (!current()) return false;
      update({playlist, phase: 'adding'});
      created();
      await insertOrdered(entries, (position, id) => this.youtube.addQueueExportItem(playlist.playlistId, position, id), () => {
        const state = this.connections.state();
        return current() && !job.cancelled && !(state.kind === 'ready' && !state.status.connected);
      }, () => update({inserted: progress.inserted + 1}));
      if (current()) update({phase: progress.inserted === entries.length ? 'complete' : 'cancelled'});
      return true;
    } catch (error) {
      if (!current()) return false;
      const problem = apiError(error);
      const uncertain = uncertainWrite(error, problem.code);
      if (!progress.playlist) {
        if (uncertain) this.refreshManagedPlaylists();
        update({phase: 'failed', creationUncertain: uncertain, message: uncertain ?
          'YouTube may have created the playlist. Refresh My Playlists and check before dismissing this result or starting again.' : problem.message});
      } else {
        update({phase: 'partial', failed: uncertain ? 0 : 1, uncertain: uncertain ? 1 : 0,
          message: uncertain ? 'The last insertion may have succeeded. Open the playlist and refresh its contents before making another change.' : problem.message});
      }
      return !!progress.playlist || uncertain;
    } finally {
      if (current()) {
        if (progress.playlist) this.refreshManagedPlaylists();
        this.job = undefined;
      }
    }
  }

}

