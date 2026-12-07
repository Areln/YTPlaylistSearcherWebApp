import { PlaybackResultsComponent } from '../playback/playback-actions.component';
import { Component, computed, effect, inject, OnDestroy, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { ConnectionStateService } from '../services/connection-state.service';
import { apiError } from '../services/api-error';
import { ManagedPlaylistItem } from '../services/managed-playlist';
import { ManagedVideoDialogComponent, ManagedVideoDialogData } from './managed-video-dialog.component';
import { ManagedVideoListComponent } from './managed-video-list.component';
import { defaultVideoCriteria, invalidVideoRange, VideoCriteria } from './managed-video-view';
import { PersonalLibraryService } from './personal-library.service';
import { indexLibrary, libraryResults } from './personal-library-view';
import { VideoToolbarComponent } from './video-toolbar.component';

@Component({
  imports: [PlaybackResultsComponent, DatePipe, FormsModule, RouterLink, MatButtonModule, MatProgressBarModule, ManagedVideoListComponent, VideoToolbarComponent],
  templateUrl: './personal-library.component.html',
  styleUrl: './personal-library.component.css'
})
export class PersonalLibraryComponent implements OnDestroy {
  readonly library = inject(PersonalLibraryService);
  readonly connections = inject(ConnectionStateService);
  private readonly dialogs = inject(MatDialog);
  private detailsDialog?: MatDialogRef<ManagedVideoDialogComponent>;
  readonly state = this.library.state;
  readonly defaultView = defaultVideoCriteria;
  readonly expandRows = (count: number) => count + 100;
  readonly criteria = signal<VideoCriteria>({...defaultVideoCriteria});
  readonly unique = signal(true);
  readonly parent = signal('');
  readonly membershipSort = signal(false);
  readonly rowsShown = signal(100);
  readonly connectionError = signal('');
  readonly valid = computed(() => !invalidVideoRange(this.criteria()));
  readonly index = computed(() => {
    const state = this.state();
    return state ? indexLibrary(state.displayed) : undefined;
  });
  readonly results = computed(() => {
    const index = this.index();
    if (!index || !this.valid()) return undefined;
    return libraryResults(index, this.criteria(), this.parent(), this.unique(), this.membershipSort());
  });
  readonly visible = computed(() => this.results()?.items.slice(0, this.rowsShown()) ?? []);
  readonly progress = computed(() => {
    const scan = this.state()?.scan;
    if (!scan) return null;
    let complete = 0;
    let occurrences = 0;
    for (const collection of scan.contents.values()) {
      if (collection.isComplete) complete++;
      occurrences += collection.items.length;
    }
    return {discovered: scan.playlists.items.length, complete, occurrences, failed: scan.failures.size,
      waiting: scan.playlists.items.length - complete - scan.failures.size};
  });

  constructor() {
    effect(() => {
      const state = this.state();
      if (!state || state.phase === 'authorization') this.detailsDialog?.close();
    });
    void this.connections.load();
  }

  ngOnDestroy() {
    this.detailsDialog?.close();
    this.library.stop();
  }

  switchMode(unique: boolean) {
    this.unique.set(unique);
    this.membershipSort.set(false);
    if (unique) this.criteria.update(c => ({...c, addedFrom: '', addedTo: '',
      sort: c.sort.startsWith('added') ? 'original' : c.sort}));
    this.rowsShown.set(100);
  }

  changeCriteria(criteria: VideoCriteria) {
    this.criteria.set(criteria);
    this.membershipSort.set(false);
    this.rowsShown.set(100);
  }

  async connect() {
    this.connectionError.set('');
    try { await this.connections.authorize('youtube', 'playlists'); }
    catch (error) { this.connectionError.set(apiError(error).message); }
  }

  details(item: ManagedPlaylistItem) {
    if (this.detailsDialog) return;
    const data: ManagedVideoDialogData = {mode: 'details', item, omitOccurrence: this.unique()};
    this.detailsDialog = this.dialogs.open(ManagedVideoDialogComponent, {
      data, disableClose: true, autoFocus: 'dialog', ariaDescribedBy: 'managed-video-description',
      width: '42rem', maxWidth: 'calc(100vw - 2rem)'
    });
    this.detailsDialog.afterClosed().subscribe(() => this.detailsDialog = undefined);
  }
}
