import { playbackVideo } from '../../playback/playback-actions.component';
import { ChangeDetectionStrategy, Component, Inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { VideoDTO } from '../../DTOs/PlaylistDTO';

@Component({
  standalone: false,
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-discover-search-details',
  templateUrl: './discover-search-details.component.html',
  styleUrls: ['./discover-search-details.component.css']
})
export class DiscoverSearchDetailsComponent {

  readonly watchUrl: string;
  readonly playbackVideo = playbackVideo;
  closeForPlayback() { this.dialog.close(); }

  constructor(@Inject(MAT_DIALOG_DATA) public data: VideoDTO, private readonly dialog: MatDialogRef<DiscoverSearchDetailsComponent>) {
    const id = encodeURIComponent(data.videoID);
    this.watchUrl = 'https://www.youtube.com/watch?v=' + id;
  }
}
