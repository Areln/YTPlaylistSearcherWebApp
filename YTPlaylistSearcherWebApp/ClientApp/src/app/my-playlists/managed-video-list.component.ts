import { PlaybackService } from '../playback/playback.service';
import { playbackVideo } from '../playback/playback-actions.component';
import { RouterLink } from '@angular/router';
import { LibraryRow } from './personal-library-view';
import { DatePipe } from '@angular/common';
import { Component, inject, input, output, signal } from '@angular/core';

import { MatDividerModule } from '@angular/material/divider';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ManagedPlaylistItem } from '../services/managed-playlist';
import { ThumbnailPreviewComponent } from '../shared/thumbnail-preview.component';
import { videoThumbnail, videoTitle, watchUrl } from './managed-video';

@Component({
  selector: 'app-managed-video-list',
  imports: [RouterLink, DatePipe, MatDividerModule, MatMenuModule, MatTooltipModule, ThumbnailPreviewComponent],
  templateUrl: './managed-video-list.component.html',
  styleUrl: './managed-video-list.component.css'
})
export class ManagedVideoListComponent {
  readonly items = input.required<readonly ManagedPlaylistItem[]>();
  readonly locked = input(false);
  readonly persistentPlayback = input(false);
  readonly playFrom = output<ManagedPlaylistItem>();
  readonly playback = inject(PlaybackService);
  readonly source = input('Personal library');
  video(item: ManagedPlaylistItem) { return playbackVideo(item, this.source(), !this.unique()); }
  readonly library = input<ReadonlyMap<ManagedPlaylistItem, LibraryRow>>();
  readonly unique = input(false);
  readonly complete = input(false);
  readonly details = output<{ item: ManagedPlaylistItem; trigger: HTMLElement }>();
  readonly remove = output<{ item: ManagedPlaylistItem; trigger: HTMLElement }>();
  readonly clipboardMessage = signal('');
  readonly videoTitle = videoTitle;
  readonly thumbnail = videoThumbnail;
  readonly watchUrl = watchUrl;

  async copy(url: string) {
    this.clipboardMessage.set('');
    try {
      await navigator.clipboard.writeText(url);
      this.clipboardMessage.set('Video URL copied.');
    } catch {
      this.clipboardMessage.set('Could not copy the video URL. Open the video in YouTube to copy its address.');
    }
  }
}
