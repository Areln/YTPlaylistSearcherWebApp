import { playbackVideo } from '../playback/playback-actions.component';
import { apiError } from '../services/api-error';
import { finalize, Subscription } from 'rxjs';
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
  readonly playbackVideo = playbackVideo;

  private readonly destroyRef = inject(DestroyRef);
  refreshWarning?: string;
  shareNotice = '';
  shareFailed = false;
  readonly sharing = new Set<string>();
  private loadSubscription?: Subscription;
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

    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(params => {
      const id = params.get('id');
      this.loadSubscription?.unsubscribe();
      this.DeselectPlaylist();
      if (id) this.PlaylistSelected(id);
    });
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
    this.loadSubscription = request.pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.isLoading = false)
    ).subscribe({
      next: playlist => {
        this.playlist = playlist;
        this.refreshWarning = playlist.refreshWarning;
        this.ResultsSearch();
      },
      error: error => {
        const details = apiError(error, 'Try again.').message;
        this.errorMessage = (refreshing ? 'Refresh failed. Showing the previously loaded playlist. ' : 'Could not load the playlist. ') + details;
      }
    });
  }
  public DeselectPlaylist() {
    this.ClearSearchString();
    this.playlist = null;
    this.shareNotice = '';
    this.shareFailed = false;
    this.refreshWarning = undefined;
    this.videosToDisplay = [];
    this.loadPlaylistForm.controls.playlistLink.patchValue('');
    this.errorMessage = null;
  }

  // TODO: Create Share component
  public CreateSharedPost(type: string, id: number) {
    const key = type + ':' + id;
    if (this.sharing.has(key)) return;
    this.sharing.add(key);
    this.shareNotice = '';
    this.shareFailed = false;
    this._playlistService.CreateSharedPost({ type, contentID: id }).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.sharing.delete(key))
    ).subscribe({
      next: () => this.shareNotice = 'Shared.',
      error: error => {
        this.shareFailed = true;
        const failure = apiError(error, 'Could not share this item.');
        this.shareNotice = failure.code === 'network_error'
          ? 'The item may have been shared. Check the feed before trying again.' : failure.message;
      }
    });
  }
  public SharePlaylist(playlist: PlaylistDTO) {
    this.CreateSharedPost("playlist", playlist.id);
  }

  public PlaylistSelected(playlistID: string) {
    this.loadSubscription?.unsubscribe();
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
