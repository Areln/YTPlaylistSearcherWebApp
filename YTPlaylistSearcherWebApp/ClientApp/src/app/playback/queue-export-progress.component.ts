import { Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { QueueExportService } from './queue-export.service';

@Component({
  selector: 'app-queue-export-progress',
  imports: [MatButtonModule, RouterLink],
  template: `
    @if (exports.progress(); as job) {
      <section class="panel export-progress" aria-label="YouTube playlist export">
        <div role="status" aria-live="polite">
          <strong>
            @switch (job.phase) {
              @case ('creating') { Creating YouTube playlist }
              @case ('adding') { Playlist created. Adding videos }
              @case ('complete') { Playlist saved }
              @case ('partial') { Playlist partially saved }
              @case ('cancelled') { Export stopped }
              @case ('failed') { Playlist creation could not be confirmed }
            }
          </strong>
          <p>{{ job.playlist?.title ?? job.title }} · {{ job.inserted }} of {{ job.total }} confirmed</p>
          @if (job.failed || job.uncertain || (!exports.busy() && job.inserted < job.total)) {
            <p>{{ job.failed }} failed · {{ job.uncertain }} uncertain ·
              {{ job.total - job.inserted - job.failed - job.uncertain }} not attempted</p>
          }
          @if (job.cancelling) { <p>Stopping after the current request. Videos already added will stay in YouTube.</p> }
        </div>
        @if (job.message) { <p class="feedback warning" role="alert">{{ job.message }}</p> }
        @if (exports.busy()) {
          <button mat-button type="button" [disabled]="job.cancelling" (click)="exports.cancel()">Stop export</button>
        } @else {
          @if (job.playlist; as playlist) {
            <a mat-button [routerLink]="['/my-playlists', playlist.playlistId]">Open in My Playlists</a>
            <a mat-button [href]="'https://www.youtube.com/playlist?list=' + playlist.playlistId"
               target="_blank" rel="noopener noreferrer">Open in YouTube</a>
          } @else if (job.creationUncertain) {
            <button mat-button type="button" [disabled]="job.verification === 'reading'" (click)="exports.verifyCreation()">Refresh My Playlists</button>
            <a mat-button routerLink="/my-playlists">Open My Playlists</a>
          }
          <button mat-button type="button" [disabled]="job.creationUncertain && job.verification !== 'checked'"
                  (click)="exports.dismiss()">{{ job.creationUncertain ? 'Dismiss after checking' : 'Dismiss' }}</button>
        }
      </section>
    }
  `,
  styles: `.export-progress { margin-block-end: var(--space-4); padding: var(--space-3); } p { margin-block: var(--space-1); }`
})
export class QueueExportProgressComponent {
  readonly exports = inject(QueueExportService);
}

