import { Component, inject, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatMenuModule } from '@angular/material/menu';
import { ManagedPlaylistItem } from '../services/managed-playlist';
import { VideoDTO } from '../DTOs/PlaylistDTO';
import { videoThumbnail } from '../my-playlists/managed-video';
import { validVideoId } from './playback-eligibility.service';
import { PlaybackService, PlaybackVideo } from './playback.service';

export function playbackVideo(item: ManagedPlaylistItem | VideoDTO, source: string, exact = true): PlaybackVideo {
  if ('videoID' in item) return {id: item.videoID, title: item.title, channel: item.channelTitle, thumbnail: item.thumbnail, source};
  return {id: item.videoId ?? '', title: item.title ?? 'YouTube video', channel: item.videoOwnerChannelTitle,
    thumbnail: videoThumbnail(item), source, managed: true,
    occurrence: exact && item.playlistId ? item.playlistId + ':' + item.playlistItemId : undefined};
}

@Component({
  selector: 'app-playback-actions',
  imports: [MatButtonModule, MatMenuModule],
  template: `
    @if (valid(video().id)) {
      <button mat-button type="button" [matMenuTriggerFor]="menu" [attr.aria-label]="'Playback actions for ' + video().title">Playback</button>
      @if (player.playingLabel(video().id, video().occurrence); as label) { <small class="playing">{{ label }}</small> }
      <mat-menu #menu="matMenu" xPosition="before">
        <button mat-menu-item (click)="select('now')">Play now</button>
        <button mat-menu-item (click)="select('next')">Play next</button>
        <button mat-menu-item (click)="select('append')">Add to queue</button>
      </mat-menu>
      @if (message) { <small role="status">{{ message }}</small> }
    }`,
  styles: `:host { display: inline-block; } small { margin-inline-start: var(--space-1); color: var(--accent); }`
})
export class PlaybackActionsComponent {
  readonly video = input.required<PlaybackVideo>();
  readonly played = output<void>();
  readonly player = inject(PlaybackService);
  readonly valid = validVideoId;
  message = '';

  select(action: 'now' | 'next' | 'append') {
    if (!this.player.action(action, this.video())) return;
    if (action === 'now') {
      this.message = '';
      this.played.emit();
    } else {
      this.message = action === 'next' ? 'Added to play next.' : 'Added to queue.';
    }
  }
}

@Component({
  selector: 'app-playback-results',
  imports: [MatButtonModule],
  template: `
    @if (hasVideo()) {
      <div class="actions">
        <button mat-stroked-button type="button" (click)="play(false)">{{ playLabel() || (partial() ? 'Play loaded results' : 'Play results') }}</button>
        <button mat-button type="button" (click)="play(true)">{{ shuffleLabel() || (partial() ? 'Shuffle loaded results' : 'Shuffle results') }}</button>
      </div>
    }`,
  styles: `.actions { display: flex; flex-wrap: wrap; gap: var(--space-2); }`
})
export class PlaybackResultsComponent {
  readonly videos = input<readonly (ManagedPlaylistItem | VideoDTO)[]>([]);
  readonly source = input.required<string>();
  readonly partial = input(false);
  readonly exact = input(true);
  readonly playLabel = input('');
  readonly shuffleLabel = input('');
  private readonly player = inject(PlaybackService);

  hasVideo() {
    return this.videos().some(item => validVideoId('videoID' in item ? item.videoID : item.videoId));
  }

  play(shuffle: boolean) {
    this.player.playResults(this.videos().map(item => playbackVideo(item, this.source(), this.exact())), shuffle, this.partial());
  }
}
