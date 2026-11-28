import { ChangeDetectionStrategy, Component } from '@angular/core';
import { FormBuilder } from '@angular/forms';
import { VideoDTO } from '../DTOs/PlaylistDTO';
import { PlaylistService } from '../services/PlaylistService';
import { MatDialog } from '@angular/material/dialog';
import { DiscoverSearchDetailsComponent } from './discover-search-details/discover-search-details.component';

@Component({
  standalone: false,
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-discover-search',
  templateUrl: './discover-search.component.html',
  styleUrls: ['./discover-search.component.css']
})
export class DiscoverSearchComponent {

  searchForm = this.formBuilder.group({
    searchInput: [''],
  });
  results: VideoDTO[] | undefined;
  isLoading: boolean = false;
  errorMessage: string | null | undefined;

  constructor(
    private formBuilder: FormBuilder,
    private service: PlaylistService,
    private dialog: MatDialog) {

  }

  private ngOnInit() {
    this.GetResults();
  }

  public GetResults() {
    if (this.isLoading) {
      return;
    }
    this.isLoading = true;
    this.errorMessage = null;
    const searchString = this.searchForm.controls.searchInput.value?.trim() ?? '';
    this.service.SearchVideos({ SearchPhrase: searchString } as AdvancedSearchRequestDTO).subscribe({
      next: results => {
        this.results = results;
        this.isLoading = false;
      },
      error: () => {
        this.results = undefined;
        this.errorMessage = 'Could not search videos. Try again.';
        this.isLoading = false;
      }
    });
  }

  public ClearSearch() {
    this.searchForm.reset({ searchInput: '' });
    this.GetResults();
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

export interface AdvancedSearchRequestDTO {
  SearchPhrase: string,
  orderByDesc: boolean,
  searchChips: SearchChipDTO[]
}

export interface SearchChipDTO {
  chipType: string,
  value: string,
  modifier: string
}
