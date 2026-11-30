
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { ManagedPlaylist, Privacy } from '../services/managed-playlist';
import { PlaylistEdit } from '../services/youtube.service';

export interface PlaylistDialogActions {
  error(): string;
  needsRefresh(): boolean;
  verify(): Promise<boolean | void>;
}

export interface MetadataDialogData extends PlaylistDialogActions {
  playlist?: ManagedPlaylist;
  save(input: PlaylistEdit): Promise<boolean>;
}

export interface DeleteDialogData extends PlaylistDialogActions {
  playlist: ManagedPlaylist;
  remove(): Promise<boolean>;
}

class PlaylistDialogOperation {
  busy = false;
  private readonly destroyRef = inject(DestroyRef);
  private readonly ref = inject(MatDialogRef);

  constructor(private dirty: () => boolean) {
    this.ref.keydownEvents().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.cancel();
      }
    });
    this.ref.backdropClick().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.cancel());
  }

  cancel() {
    if (!this.busy && (!this.dirty() || window.confirm('Discard your unsaved changes?'))) this.ref.close();
  }

  async submit(action: () => Promise<boolean | void>) {
    if (this.busy) return;
    this.busy = true;
    let completed = false;
    try {
      completed = !!(await action());
      if (completed) this.ref.close(true);
    } finally {
      if (!completed) this.busy = false;
    }
  }
}

@Component({
  imports: [FormsModule, MatDialogModule, MatButtonModule, MatProgressBarModule],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './playlist-metadata-dialog.html',
  styleUrl: './playlist-dialogs.css'
})
export class PlaylistMetadataDialog {
  readonly data: MetadataDialogData = inject(MAT_DIALOG_DATA);
  readonly playlist = this.data.playlist;
  title = this.playlist?.title ?? '';
  description = this.playlist?.description ?? '';
  visibility: Privacy | '' = this.playlist ? this.playlist.visibility ?? '' : 'private';
  attempted = false;
  private readonly initial = JSON.stringify([this.title, this.description, this.visibility]);
  get changed() { return this.initial !== JSON.stringify([this.title, this.description, this.visibility]); }
  readonly operation = new PlaylistDialogOperation(() => this.changed);
  readonly options: { value: Privacy; name: string; detail: string }[] = [
    { value: 'private', name: 'Private', detail: 'Only you can view this playlist.' },
    { value: 'unlisted', name: 'Unlisted', detail: 'Anyone with the link can view it.' },
    { value: 'public', name: 'Public', detail: 'Anyone can find and view it.' }
  ];

  submit() {
    this.attempted = true;
    const title = this.title.trim();
    const privacyStatus = this.visibility;
    if (!title || title.length > 150 || this.description.length > 5000 || !privacyStatus ||
        (this.playlist && !this.changed) || this.data.needsRefresh()) return;
    return this.operation.submit(() => this.data.save({title, description: this.description, privacyStatus}));
  }
}

@Component({
  imports: [FormsModule, MatDialogModule, MatButtonModule, MatProgressBarModule],
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './playlist-delete-dialog.html',
  styleUrl: './playlist-dialogs.css'
})
export class PlaylistDeleteDialog {
  readonly data: DeleteDialogData = inject(MAT_DIALOG_DATA);
  readonly operation = new PlaylistDialogOperation(() => false);
  acknowledged = false;
  verificationMessage = '';

  submit() {
    if (this.acknowledged && !this.data.needsRefresh()) return this.operation.submit(() => this.data.remove());
    return undefined;
  }

  verify() {
    this.acknowledged = false;
    return this.operation.submit(async () => {
      const inaccessible = await this.data.verify();
      if (!inaccessible && !this.data.needsRefresh() && !this.data.error()) {
        this.verificationMessage = 'The playlist is still accessible. Confirm again if you still want to delete it.';
      }
      return inaccessible;
    });
  }
}
