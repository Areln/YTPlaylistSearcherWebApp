import { finalize } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { FormBuilder, FormGroup } from '@angular/forms';
import { PlaylistDTO, VideoDTO } from '../DTOs/PlaylistDTO';
import { ActivatedRoute } from '@angular/router'
import { PlaylistService } from '../services/PlaylistService';
import { MatDialog } from '@angular/material/dialog';
import { DiscoverSearchDetailsComponent } from '../discover-search/discover-search-details/discover-search-details.component';

@Component({
  standalone: false,
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-playlist-search',
  templateUrl: './playlist-search.component.html',
  styleUrls: ['./playlist-search.component.scss']
})
export class PlaylistSearchComponent {

  private readonly destroyRef = inject(DestroyRef);
  refreshWarning?: string;
  isLoading: boolean = false;
  errorMessage: string | null | undefined;
  loadPlaylistForm!: FormGroup;
  resultSearchForm!: FormGroup;
  playlist!: PlaylistDTO | null;
  playlistID!: string;
  defaultSearch: string | null;
  videosToDisplay: VideoDTO[] = [];
  pageIndex = 0;
  pageSize = 10;

  get pagedVideos(): VideoDTO[] {
    const start = this.pageIndex * this.pageSize;
    return this.videosToDisplay.slice(start, start + this.pageSize);
  }

  constructor(
    private formBuilder: FormBuilder,
    private route: ActivatedRoute,
    private _playlistService: PlaylistService,
    private dialog: MatDialog) {

    this.defaultSearch = this.route.snapshot.paramMap.get('id');

    this.loadPlaylistForm = formBuilder.group({
      playlistLink: [this.defaultSearch],
    });

    this.resultSearchForm = formBuilder.group({
      searchInput: [''],
    });

    if (this.defaultSearch != null && this.defaultSearch != '') {
      this.PlaylistSubmit();
    }
  }

  public getPlaylistLinkInput(): string {
    const input = this.loadPlaylistForm.controls.playlistLink.value?.trim() ?? '';
    if (/^[a-zA-Z0-9_-]+$/.test(input)) {
      return input;
    }

    try {
      const url = new URL(input);
      const isYouTube = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'].includes(url.hostname);
      const id = url.searchParams.get('list') ?? '';
      return isYouTube && /^[a-zA-Z0-9_-]+$/.test(id) ? id : '';
    } catch {
      return '';
    }
  }

  public getSearchInput(): string {
    return this.resultSearchForm.controls.searchInput.value as string;
  }

  public PlaylistSubmit() {
    if (this.isLoading) {
      return;
    }

    this.playlistID = this.getPlaylistLinkInput();
    if (!this.playlistID) {
      this.errorMessage = 'Enter a YouTube playlist URL or ID.';
      return;
    }

    this.errorMessage = null;
    this.isLoading = true;

    this.load(this._playlistService.GetPlaylist(this.playlistID), false);
  }
  public ResultsSearch() {
    this.pageIndex = 0;
    const searchString = this.getSearchInput().trim().toLowerCase();

    if (this.playlist != null) {
      this.videosToDisplay = searchString
        ? this.playlist.videos.filter(video =>
            video.title?.toLowerCase().includes(searchString)
            || video.channelTitle?.toLowerCase().includes(searchString))
        : this.playlist.videos;
    }
  }

  public ClearSearchString() {
    this.resultSearchForm.controls.searchInput.patchValue('');
    this.ResultsSearch();
  }

  public RefreshPlaylist() {
    if (this.isLoading) return;
    this.load(this._playlistService.RefreshPlaylist(this.playlistID), true);
  }

  private load(request: ReturnType<PlaylistService['GetPlaylist']>, refreshing: boolean) {
    this.errorMessage = null;
    this.refreshWarning = undefined;
    this.isLoading = true;
    request.pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.isLoading = false)
    ).subscribe({
      next: playlist => {
        this.playlist = playlist;
        this.refreshWarning = playlist.refreshWarning;
        this.ResultsSearch();
      },
      error: error => {
        const details = typeof error?.error?.message === 'string' ? error.error.message : 'Try again.';
        this.errorMessage = (refreshing ? 'Refresh failed. Showing the previously loaded playlist. ' : 'Could not load the playlist. ') + details;
      }
    });
  }
  public DeselectPlaylist() {
    this.ClearSearchString();
    this.playlist = null;
    this.refreshWarning = undefined;
    this.videosToDisplay = [];
    this.loadPlaylistForm.controls.playlistLink.patchValue('');
    this.errorMessage = null;
  }

  // TODO: Create Share component
  public CreateSharedPost(type: string, id: number) {
    this._playlistService.CreateSharedPost({ type: type, contentID: id}).subscribe(result => { });
  }

  public SharePlaylist(playlist: PlaylistDTO) {
    this.CreateSharedPost("playlist", playlist.id);
  }

  public PlaylistSelected(playlistID: string) {
    this.loadPlaylistForm.controls.playlistLink.patchValue(playlistID);
    this.PlaylistSubmit();
  }

  public SelectVideo(video: VideoDTO) {
    this.dialog.open(DiscoverSearchDetailsComponent,
      {
        data: video,
        maxWidth: 'calc(100vw - 24px)',
        disableClose: false
      });
  }
}
