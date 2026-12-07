import { PlaybackActionsComponent, playbackVideo } from '../playback/playback-actions.component';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { InlineVideoPlayerComponent } from '../playback/inline-video-player.component';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule } from '@angular/material/dialog';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { ManagedPlaylistItem } from '../services/managed-playlist';
import { ThumbnailPreviewComponent } from '../shared/thumbnail-preview.component';
import { PlaylistDialogActions, PlaylistDialogOperation } from './playlist-dialogs';
import { parseVideoInput, videoThumbnail, videoTitle, watchUrl } from './managed-video';

export type ManagedVideoDialogData =
  | { mode: 'details'; item: ManagedPlaylistItem; omitOccurrence?: boolean; playbackSource?: string }
  | ({ mode: 'add'; playlistTitle: string; save(id: string): Promise<boolean> } & PlaylistDialogActions)
  | ({ mode: 'remove'; playlistTitle: string; item: ManagedPlaylistItem; save(): Promise<boolean> } & PlaylistDialogActions);

@Component({
  imports: [PlaybackActionsComponent, InlineVideoPlayerComponent, DatePipe, FormsModule, MatButtonModule, MatDialogModule, MatProgressBarModule, ThumbnailPreviewComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './managed-video-dialog.component.html',
  styleUrls: ['./playlist-dialogs.css', './managed-video-dialog.component.css']
})
export class ManagedVideoDialogComponent {
  readonly data: ManagedVideoDialogData = inject(MAT_DIALOG_DATA);
  readonly operation = new PlaylistDialogOperation(() => this.data.mode === 'add' && !!this.input.trim());
  readonly title = videoTitle;
  readonly thumbnail = videoThumbnail;
  readonly watchUrl = watchUrl;
  input = '';
  attempted = false;

  readonly playbackVideo = playbackVideo;

  submit() {
    const data = this.data;
    if (data.mode === 'details' || data.needsRefresh()) return;
    if (data.mode === 'remove') return this.operation.submit(() => data.save());
    this.attempted = true;
    const id = parseVideoInput(this.input);
    if (id) return this.operation.submit(() => data.save(id));
    return undefined;
  }

  get validInput() { return !!parseVideoInput(this.input); }
}
