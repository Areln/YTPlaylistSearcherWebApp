import { ManagedCollection, ManagedPlaylist, ManagedPlaylistItem } from '../services/managed-playlist';
import { PlaybackQueueService, QueueEntry } from './playback-queue.service';
import { effect, inject, Injectable, NgZone, signal } from '@angular/core';
import { AuthGuard } from '../AuthGuard';
import { ConnectionStateService } from '../services/connection-state.service';
import { apiError } from '../services/api-error';
import { PlaybackEligibilityService, validVideoId } from './playback-eligibility.service';
import { YouTubePlayer } from './youtube-player-api';

export interface PlaybackVideo {
  id: string;
  title: string;
  channel?: string | null;
  source?: string | null;
  managed?: boolean;
  occurrence?: string;
  thumbnail?: string;
}

const states: Record<number, string> = {'-1': 'Ready', 0: 'Ended', 1: 'Playing', 2: 'Paused', 3: 'Buffering', 5: 'Cued'};
export function playerError(code: number) {
  switch (code) {
    case 2: return 'YouTube rejected the video identifier.';
    case 5: return 'YouTube could not play this video in the browser.';
    case 100: return 'This video is unavailable in the embedded player.';
    case 101:
    case 150: return 'The video owner does not allow embedded playback.';
    case 153: return 'YouTube could not identify this app. Check the browser and app referrer policy.';
    default: return 'YouTube could not play this video.';
  }
}

@Injectable({providedIn: 'root'})
export class PlaybackService {
  private readonly auth = inject(AuthGuard);
  private readonly connections = inject(ConnectionStateService);
  private readonly eligibility = inject(PlaybackEligibilityService);
  private readonly zone = inject(NgZone);
  private session = this.auth.session();
  private generation = 0;
  private selection = 0;
  private playingOccurrence = false;
  private awaitingCue = false;
  private cueTimeout?: ReturnType<typeof setTimeout>;
  private autoPlay = false;
  private waitingForPage = false;
  readonly waitingForVisibility = signal(false);
  private failures = 0;
  private startingKey?: string;
  private readonly verified = new Map<string, number>();
  readonly queue = inject(PlaybackQueueService);
  private player?: YouTubePlayer;
  private timer?: ReturnType<typeof setInterval>;
  private pauseRequested = false;
  private preferredAudio?: {volume: number; muted: boolean};

  readonly video = signal<PlaybackVideo | null>(null);
  readonly embed = signal<{id: string; generation: number} | null>(null);
  readonly status = signal('No video selected');
  readonly error = signal('');
  readonly ready = signal(false);
  readonly visible = signal(false);
  readonly competingPlayer = signal(0);
  readonly metrics = signal<{position: number; duration: number; volume: number; muted: boolean} | null>(null);

  constructor() {
    effect(() => {
      const session = this.auth.session();
      const connection = this.connections.state();
      if (this.session !== session) {
        this.close();
        this.preferredAudio = undefined;
        this.verified.clear();
        this.session = session;
      } else if ((this.video()?.managed || this.queue.hasPrivateEntries()) && connection.kind === 'ready' && !connection.status.connected) this.close();
    });
  }

  action(action: 'now' | 'next' | 'append', video: PlaybackVideo) {
    if (!validVideoId(video.id) || !this.useCurrentSession()) return false;
    if (action === 'now') {
      const same = this.video()?.id === video.id && this.ready();
      void this.request(video, false, true);
      if (same) this.play();
    } else if (!this.queue.order().length && !this.queue.playlist()) {
      void this.request(video);
      this.queue.status.set('Added to queue. Use Play when ready.');
    } else {
      this.queue.insert(this.queue.createEntry(video), action === 'next');
    }
    return true;
  }

  playResults(videos: PlaybackVideo[], shuffle: boolean, partial: boolean) {
    if (!this.useCurrentSession()) return;
    const entries = videos.filter(video => validVideoId(video.id)).map(video => this.queue.createEntry(video));
    if (!entries.length) return;
    this.resetNavigation();
    this.queue.snapshot(entries, shuffle, partial);
    this.selectEntry(this.queue.order()[0]);
  }

  playingLabel(id: string | null, occurrence?: string) {
    const video = this.video();
    if (!video || id !== video.id || (occurrence && occurrence !== video.occurrence)) return '';
    const status = this.status();
    return status === 'Playing' || status === 'Paused' ? status : '';
  }
  async request(video: PlaybackVideo, retry = false, autoplay = false) {
    if (!validVideoId(video.id) || !this.useCurrentSession()) return;
    if (retry) {
      await this.loadVideo(video, false, true);
      return;
    }
    const same = this.video()?.id === video.id && this.session === this.auth.session();
    const alreadySingle = !this.queue.playlist() && this.queue.order().length === 1;
    if (same && alreadySingle && this.ready()) {
      this.video.set(video);
      this.queue.single(this.queue.createEntry(video));
      return;
    }
    if (same && alreadySingle && !autoplay) return;
    this.resetNavigation();
    this.queue.single(this.queue.createEntry(video));
    if (same && this.ready()) { this.video.set(video); return; }
    await this.loadVideo(video, autoplay);
  }

  startPlaylist(playlist: ManagedPlaylist, items: ManagedCollection<ManagedPlaylistItem>, shuffle: boolean, itemId?: string) {
    if (!this.useCurrentSession()) return;
    this.resetNavigation();
    this.selection++;
    this.pause();
    this.ready.set(false);
    this.error.set('');
    this.video.set(null);
    this.queue.open(playlist, items, shuffle);
    this.startingKey = itemId;
    this.queueProgress();
    this.retryQueue();
  }

  retryQueue() {
    void this.queue.retrieve(() => this.queueProgress(), () => this.close());
  }

  stopQueueLoading() {
    this.queue.cancel();
    this.queueProgress();
  }

  shuffleLoaded() {
    this.queue.applyShuffle(true);
    this.queueProgress();
  }

  private queueProgress() {
    if (this.queue.shufflePending()) return;
    if (!this.queue.current()) {
      const start = this.startingKey
        ? this.queue.order().find(row => row.key === this.startingKey)
        : this.queue.candidate(1);
      if (start?.id) this.selectEntry(start);
      else if (start) {
        this.queue.select(start.key);
        this.queue.fail(start.key);
        this.advance(false);
      }
      else if (this.queue.phase() !== 'loading') this.queue.status.set(this.startingKey
        ? 'The selected occurrence could not be found. Choose a loaded video.'
        : 'No playable entries were found in the loaded queue.');
    } else if (this.waitingForPage && (this.queue.candidate(1) || this.queue.phase() !== 'loading')) {
      this.waitingForPage = false;
      this.advance(!!this.embed());
    }
  }

  selectEntry(entry: QueueEntry, automatic = false) {
    if (!entry.id || !this.session || this.session !== this.auth.session()) return;
    if (!automatic) this.failures = 0;
    const playlist = this.queue.playlist();
    this.waitingForPage = false;
    this.waitingForVisibility.set(false);
    this.startingKey = undefined;
    this.queue.select(entry.key);
    void this.loadVideo({id: entry.id, title: entry.title, channel: entry.channel, source: entry.source ?? playlist?.title, occurrence: entry.occurrence,
      managed: !!playlist || entry.managed}, true);
  }

  previous() {
    if ((this.metrics()?.position ?? 0) > 3) { this.seek(0); return; }
    const entry = this.queue.candidate(-1);
    if (entry) this.selectEntry(entry);
  }

  next() { this.failures = 0; this.advance(false); }

  continueQueue() {
    if (!this.visible()) return;
    this.waitingForVisibility.set(false);
    this.advance(true);
  }

  private advance(automatic: boolean) {
    if (automatic && !this.visible()) {
      this.waitingForVisibility.set(true);
      this.queue.status.set('Playback paused. Continue when the player is visible.');
      return;
    }
    const current = this.queue.order().find(row => row.key === this.queue.current());
    if (automatic && this.queue.repeat() === 'One' && current && !this.queue.skipped().has(current.key)) {
      this.selectEntry(current, true);
      return;
    }
    const next = this.queue.candidate(1, this.queue.repeat() === 'All');
    if (next) { this.selectEntry(next, automatic); return; }
    this.waitingForPage = this.queue.phase() === 'loading';
    this.queue.status.set(this.waitingForPage ? 'Waiting for more queue entries.' :
      this.queue.phase() === 'complete' ? 'Queue finished.' : 'Reached the end of the loaded entries. Queue incomplete.');
  }

  private resetNavigation() {
    this.waitingForPage = false;
    this.waitingForVisibility.set(false);
    this.startingKey = undefined;
    this.failures = 0;
  }

  private async loadVideo(video: PlaybackVideo, autoPlay: boolean, retry = false) {
    const selection = ++this.selection;
    if (!this.player && this.embed()) {
      this.generation++;
      this.embed.set(null);
      this.visible.set(false);
    }
    const session = this.auth.session();
    const current = () => selection === this.selection && !!session && session === this.auth.session();
    if (this.session !== session) {
      this.preferredAudio = undefined;
      this.verified.clear();
    }
    this.session = session;
    this.playingOccurrence = false;
    this.awaitingCue = false;
    clearTimeout(this.cueTimeout);
    this.autoPlay = autoPlay;
    this.ready.set(false);
    this.pause();
    this.error.set('');
    this.metrics.set(null);
    this.video.set(video);
    this.status.set('Checking playback eligibility');
    try {
      const expiry = this.verified.get(video.id) ?? 0;
      if (retry || expiry <= Date.now()) {
        const eligible = await this.eligibility.check(video.id);
        if (!current()) return;
        if (!eligible) {
          this.videoFailure('Embedded playback is unavailable. Watch this video on YouTube.', true);
          return;
        }
        if (this.verified.size >= 100) this.verified.delete(this.verified.keys().next().value!);
        this.verified.set(video.id, Date.now() + 5 * 60_000);
      }
      if (!current()) return;
      this.autoPlay = this.autoPlay && this.visible();
      if (this.player) {
        this.awaitingCue = true;
        this.status.set('Cueing video');
        this.cueTimeout = setTimeout(() => {
          if (current() && this.awaitingCue) this.videoFailure('YouTube did not cue the video. Try again.', false);
        }, 15000);
        this.player.cueVideoById(video.id, 0);
      } else {
        this.autoPlay = autoPlay;
        this.status.set('Loading YouTube player API');
        this.embed.set({id: video.id, generation: ++this.generation});
      }
    } catch (error) {
      if (current()) this.videoFailure(apiError(error, 'Could not verify playback.').message, false);
    }
  }

  private videoFailure(message: string, definitive: boolean) {
    this.pause();
    this.playingOccurrence = false;
    this.awaitingCue = false;
    clearTimeout(this.cueTimeout);
    this.autoPlay = false;
    this.ready.set(false);
    this.error.set(message);
    this.status.set('Playback error');
    const key = this.queue.current();
    if (definitive && key) {
      this.queue.fail(key);
      const next = this.queue.candidate(1);
      if (!this.queue.playlist()) return;
      if (++this.failures < 5 && (this.visible() || !this.embed())) {
        if (next) {
          this.selectEntry(next, true);
          return;
        }
        if (this.queue.phase() === 'loading') {
          this.waitingForPage = true;
          this.queue.status.set('Waiting for more queue entries.');
          return;
        }
      }
      this.queue.status.set('Playback stopped. Choose another available entry to continue.');
    }
  }

  private useCurrentSession() {
    const session = this.auth.session();
    if (!session) return false;
    if (this.session !== session) {
      this.close();
      this.preferredAudio = undefined;
      this.session = session;
    }
    return true;
  }

  playerFailed(generation: number, code: number) {
    if (this.current(generation) && (this.ready() || this.awaitingCue || !this.player))
      this.videoFailure(playerError(code), [2, 100, 101, 150].includes(code));
  }

  current(generation: number) {
    return generation === this.generation && this.session === this.auth.session() && !!this.session;
  }

  initializing(generation: number) {
    if (this.current(generation)) this.status.set('Initializing player');
  }

  attach(generation: number, player: YouTubePlayer) {
    if (!this.current(generation)) return;
    this.player = player;
    this.pauseRequested = false;
    if (this.preferredAudio) {
      player.setVolume(this.preferredAudio.volume);
      if (this.preferredAudio.muted) player.mute();
    }
    this.ready.set(true);
    this.status.set('Ready');
    this.sample();
    this.playIfRequested();
  }

  stateChanged(generation: number, value: number) {
    if (!this.current(generation)) return;
    if (value !== 1 && value !== 3) this.pauseRequested = false;
    if (this.awaitingCue && value === 5) {
      clearTimeout(this.cueTimeout);
      this.awaitingCue = false;
      this.ready.set(true);
      this.status.set('Cued');
      this.sample();
      this.playIfRequested();
      return;
    }
    if (!this.ready()) {
      if (value === 1) this.pause();
      return;
    }
    if (value === 0) {
      const elapsed = this.player?.getCurrentTime();
      const duration = this.player?.getDuration();
      if (!this.playingOccurrence || this.player?.getPlayerState() !== 0 ||
          (duration && elapsed !== undefined && elapsed < duration - 2)) return;
    }
    if (value === 1 && !this.visible()) {
      this.pause();
      return;
    }
    this.status.set(states[value] ?? 'Ready');
    this.sample();
    this.stopTimer();
    if (value === 1) {
      this.playingOccurrence = true;
      this.failures = 0;
      const key = this.queue.current();
      if (key) this.queue.recover(key);
      this.timer = this.zone.runOutsideAngular(() => setInterval(() => this.sample(), 1000));
    } else if (value === 0) {
      this.playingOccurrence = false;
      this.advance(true);
    }
  }

  autoplayBlocked(generation: number) {
    if (this.current(generation) && this.ready()) this.status.set('Playback was blocked. Use Play or the YouTube controls.');
  }

  fail(generation: number, message: string) {
    if (!this.current(generation)) return;
    this.pause();
    this.error.set(message);
    this.player = undefined;
    this.embed.set(null);
    this.ready.set(false);
    this.status.set('Playback error');
  }

  setVisible(visible: boolean) {
    if (this.visible() === visible) return;
    this.visible.set(visible);
    if (!visible) {
      this.autoPlay = false;
      if (this.status() === 'Playing' || this.status() === 'Buffering') this.pause();
    }
  }

  suspendForInline() {
    this.competingPlayer.update(count => count + 1);
    this.setVisible(false);
    return () => this.competingPlayer.update(count => Math.max(0, count - 1));
  }

  private playIfRequested() {
    if (this.autoPlay) this.play();
    this.autoPlay = false;
  }

  play() {
    if (this.waitingForVisibility()) this.continueQueue();
    else if (this.visible() && !this.competingPlayer() && this.ready()) {
      this.pauseRequested = false;
      this.player?.playVideo();
    }
  }
  pause() {
    if (this.player && !this.pauseRequested) {
      this.pauseRequested = true;
      this.player.pauseVideo();
    }
    this.stopTimer();
  }
  seek(position: number) {
    const duration = this.metrics()?.duration;
    if (duration && Number.isFinite(position)) this.player?.seekTo(Math.max(0, Math.min(position, duration)), true);
    this.sample();
  }
  volume(value: number) {
    if (Number.isFinite(value)) this.player?.setVolume(Math.min(100, Math.max(0, value)));
    this.sample();
  }
  toggleMute() {
    if (this.player?.isMuted()) this.player.unMute();
    else this.player?.mute();
    this.sample();
  }

  close() {
    this.generation++;
    this.selection++;
    clearTimeout(this.cueTimeout);
    this.playingOccurrence = this.awaitingCue = this.autoPlay = false;
    this.resetNavigation();
    this.queue.clear();
    this.verified.clear();
    if (this.player) this.sample();
    this.pause();
    this.player = undefined;
    this.pauseRequested = false;
    this.ready.set(false);
    this.visible.set(false);
    this.metrics.set(null);
    this.embed.set(null);
    this.video.set(null);
    this.error.set('');
    this.status.set('No video selected');
  }

  private stopTimer() {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
  }

  private sample() {
    const player = this.player;
    if (!player) return;
    const position = player.getCurrentTime();
    const duration = player.getDuration();
    const volume = player.getVolume();
    const muted = player.isMuted();
    if ([position, duration, volume].every(Number.isFinite)) {
      this.metrics.set({position, duration, volume, muted});
      this.preferredAudio = {volume, muted};
    }
  }
}
