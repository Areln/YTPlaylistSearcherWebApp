
import { Component, computed, input, output } from '@angular/core';
import { TitleCasePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatTooltipModule } from '@angular/material/tooltip';
import { SharedModule } from '../shared/shared.module';
import { ManagedPlaylist } from '../services/managed-playlist';

@Component({
  selector: 'app-playlist-navigation',
  imports: [TitleCasePipe, FormsModule, MatButtonModule, MatTooltipModule, SharedModule],
  templateUrl: './playlist-navigation.component.html',
  styleUrl: './playlist-navigation.component.css'
})
export class PlaylistNavigationComponent {
  readonly playlists = input.required<readonly ManagedPlaylist[]>();
  readonly selectedId = input<string>();
  readonly filter = input('');
  readonly loading = input(false);
  readonly complete = input(false);
  readonly more = input(false);
  readonly error = input('');
  readonly paginationIssue = input(false);
  readonly locked = input(false);
  readonly filterChange = output<string>();
  readonly selectPlaylist = output<string>();
  readonly create = output<void>();
  readonly collapse = output<void>();
  readonly loadMore = output<void>();
  readonly retry = output<void>();

  readonly matches = computed(() => {
    const query = this.filter().trim().toLowerCase();
    return this.playlists().filter(playlist => this.title(playlist).toLowerCase().includes(query));
  });

  title(playlist: ManagedPlaylist) { return playlist.title ?? 'Untitled playlist'; }

  clearFilter(field: HTMLInputElement) {
    this.filterChange.emit('');
    field.focus();
  }
}
