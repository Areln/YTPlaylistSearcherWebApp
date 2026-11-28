import { ChangeDetectionStrategy, Component, EventEmitter, Output } from '@angular/core';
import { PlaylistDTO } from '../DTOs/PlaylistDTO';
import { PlaylistService } from '../services/PlaylistService';

@Component({
  standalone: false,
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-playlists-view',
  templateUrl: './playlists-view.component.html',
  styleUrls: ['./playlists-view.component.css']
})
export class PlaylistsViewComponent {

  isLoading: boolean = false;
  errorMessage: string | null | undefined;
  playlists: PlaylistDTO[] = [];
  @Output() selectedPlaylist = new EventEmitter<string>();
  @Output() sharedPlaylists = new EventEmitter<PlaylistDTO>();

  constructor(playlistService: PlaylistService) {
    this.isLoading = true;

    playlistService.GetPlaylists().subscribe(result => {
      this.isLoading = false;
      this.playlists = result;
    }, () => {
      this.isLoading = false;
      this.errorMessage = 'Could not load previously searched playlists.';
    });
  }

  playlistClick(playlistID: string) {
    this.selectedPlaylist.emit(playlistID);
  }

  sharePlaylist(playlist: PlaylistDTO) {
    this.sharedPlaylists.emit(playlist);
  }

}
