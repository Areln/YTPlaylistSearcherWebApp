import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { AuthGuard, BrowserSession } from '../AuthGuard';
import { apiError } from './api-error';
import { YouTubeConnection, YouTubeService } from './youtube.service';

export type ConnectionState =
  | { kind: 'idle' | 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; status: YouTubeConnection; refreshError?: string };

const idle: ConnectionState = { kind: 'idle' };

@Injectable({ providedIn: 'root' })
export class ConnectionStateService {
  private readonly auth = inject(AuthGuard);
  private readonly youtube = inject(YouTubeService);
  private readonly snapshot = signal<{ session: BrowserSession; state: ConnectionState } | null>(null);
  private readonly working = signal<BrowserSession | null>(null);
  private pending?: { session: BrowserSession; task: Promise<void> };

  readonly state = computed(() => {
    const snapshot = this.snapshot();
    return snapshot?.session === this.auth.session() ? snapshot.state : idle;
  });
  readonly busy = computed(() => this.working() !== null && this.working() === this.auth.session());

  constructor() {
    effect(() => {
      const session = this.auth.session();
      if (this.snapshot()?.session !== session) this.snapshot.set(null);
      if (this.working() !== session) this.working.set(null);
      if (this.pending?.session !== session) this.pending = undefined;
    });
  }

  load(force = false): Promise<void> {
    const session = this.auth.session();
    if (!session) return Promise.resolve();
    if (this.pending?.session === session) return this.pending.task;
    if (!force && this.state().kind !== 'idle') return Promise.resolve();

    this.snapshot.set({ session, state: { kind: 'loading' } });
    return this.fetch(session);
  }

  async authorize(action: 'link' | 'youtube', from: 'settings' | 'playlists'): Promise<void> {
    const session = this.auth.session();
    if (!session || this.busy()) return;
    this.working.set(session);
    try { await this.youtube.authorize(action, from, () => this.auth.session() === session); }
    finally { if (this.working() === session) this.working.set(null); }
  }

  async disconnect(): Promise<boolean> {
    const session = this.auth.session();
    const current = this.state();
    if (!session || this.busy() || current.kind !== 'ready' || !current.status.connected) return false;

    this.working.set(session);
    try {
      await this.youtube.disconnect();
      if (this.auth.session() !== session) return false;
      // Invalidate any read started before the server confirmed the disconnect.
      this.pending = undefined;
      const confirmed = { ...current.status, connected: false };
      this.snapshot.set({ session, state: { kind: 'ready', status: confirmed } });
      await this.fetch(session, confirmed);
      return this.auth.session() === session;
    } finally {
      if (this.working() === session) this.working.set(null);
    }
  }

  private fetch(session: BrowserSession, confirmed?: YouTubeConnection): Promise<void> {
    const request = { session, task: Promise.resolve() };
    this.pending = request;
    request.task = this.youtube.status().then(status => {
      if (this.pending === request && this.auth.session() === session)
        this.snapshot.set({ session, state: { kind: 'ready', status } });
    }).catch(error => {
      if (this.pending !== request || this.auth.session() !== session) return;
      const message = apiError(error, 'Could not check connection status. Try again.').message;
      this.snapshot.set({ session, state: confirmed
        ? { kind: 'ready', status: confirmed, refreshError: message }
        : { kind: 'error', message } });
    }).finally(() => {
      if (this.pending === request) this.pending = undefined;
    });
    return request.task;
  }
}

export function connectionNotice(result: string | null, state: ConnectionState):
  { text: string; tone: 'success' | 'warning' } | undefined {
  if (!result) return undefined;
  if (result === 'connected' || result === 'linked') {
    if (state.kind !== 'ready') return undefined;
    if (result === 'connected' && state.status.connected) return { text: 'YouTube permission saved.', tone: 'success' };
    if (result === 'linked' && state.status.linked) return { text: 'Google sign-in linked to your app account.', tone: 'success' };
    return undefined;
  }
  const messages: Record<string, string> = {
    cancelled: 'Google authorization was cancelled or expired. Start again when ready.',
    'permission-required': 'YouTube playlist permission was not granted. Connect YouTube to try again.',
    'already-linked': 'This Google identity could not be linked. A Google identity can be linked to one app account.',
    conflict: 'The connection changed during authorization. Check its status and try again.',
    'session-expired': 'Your app session expired during authorization. Sign in again to continue.'
  };
  return { text: messages[result] ?? 'Google authorization did not finish. Try again.', tone: 'warning' };
}
