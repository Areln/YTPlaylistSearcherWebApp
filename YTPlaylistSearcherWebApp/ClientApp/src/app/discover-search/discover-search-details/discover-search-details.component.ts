import { ChangeDetectionStrategy, Component, Inject } from '@angular/core';
import { MAT_DIALOG_DATA } from '@angular/material/dialog';
import { VideoDTO } from '../../DTOs/PlaylistDTO';

@Component({
  standalone: false,
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-discover-search-details',
  templateUrl: './discover-search-details.component.html',
  styleUrls: ['./discover-search-details.component.css']
})
export class DiscoverSearchDetailsComponent {

  readonly embedUrl: string;
  readonly watchUrl: string;

  constructor(@Inject(MAT_DIALOG_DATA) public data: VideoDTO) {
    const id = encodeURIComponent(data.videoID);
    this.embedUrl = 'https://www.youtube-nocookie.com/embed/' + id;
    this.watchUrl = 'https://www.youtube.com/watch?v=' + id;
  }
}
