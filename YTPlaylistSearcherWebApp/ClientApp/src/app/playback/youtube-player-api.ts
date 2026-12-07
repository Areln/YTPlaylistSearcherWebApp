import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';

export interface YouTubePlayer {
  cueVideoById(id: string, startSeconds: number): void;
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  setVolume(value: number): void;
  getVolume(): number;
  mute(): void;
  unMute(): void;
  isMuted(): boolean;
  getDuration(): number;
  getPlayerState(): number;
  getCurrentTime(): number;
  destroy(): void;
}

interface Event<T = undefined> { target: YouTubePlayer; data: T }
export interface PlayerEvents {
  onReady(event: Event): void;
  onStateChange(event: Event<number>): void;
  onError(event: Event<number>): void;
  onAutoplayBlocked(): void;
}

interface PlayerApi {
  Player: new (iframe: HTMLIFrameElement, options: {events: PlayerEvents}) => YouTubePlayer;
}

type YouTubeWindow = Window & {YT?: PlayerApi; onYouTubeIframeAPIReady?: () => void};

@Injectable({providedIn: 'root'})
export class YouTubePlayerApiLoader {
  private readonly document = inject(DOCUMENT);
  private pending?: Promise<PlayerApi>;

  load(): Promise<PlayerApi> {
    const view = this.document.defaultView as YouTubeWindow | null;
    if (!view) return Promise.reject(new Error('YouTube player requires a browser.'));
    if (view.YT?.Player) return Promise.resolve(view.YT);
    if (this.pending) return this.pending;

    const source = 'https://www.youtube.com/iframe_api';
    const existing = Array.from(this.document.scripts).find(script => script.src === source);
    const script = existing ?? this.document.createElement('script');
    const previous = view.onYouTubeIframeAPIReady;
    this.pending = new Promise<PlayerApi>((resolve, reject) => {
      const timeout = view.setTimeout(() => fail(), 12000);
      const cleanup = () => {
        view.clearTimeout(timeout);
        script.removeEventListener('error', fail);
        if (view.onYouTubeIframeAPIReady === ready) view.onYouTubeIframeAPIReady = previous;
      };
      const fail = () => {
        cleanup();
        if (!existing) script.remove();
        reject(new Error('Could not load the YouTube player API.'));
      };
      const ready = () => {
        try { previous?.(); }
        finally {
          if (view.YT?.Player) {
            cleanup();
            resolve(view.YT);
          }
        }
      };
      view.onYouTubeIframeAPIReady = ready;
      script.addEventListener('error', fail, {once: true});
      if (!existing) {
        script.src = source;
        script.referrerPolicy = 'strict-origin-when-cross-origin';
        script.async = true;
        this.document.head.append(script);
      }
    }).catch(error => {
      this.pending = undefined;
      throw error;
    });
    return this.pending;
  }
}
