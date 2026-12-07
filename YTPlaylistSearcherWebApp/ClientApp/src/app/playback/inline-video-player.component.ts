import { PlaybackQueueService } from './playback-queue.service';
import { Component, inject, input, OnDestroy } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { PlaybackService } from './playback.service';
import { YouTubePlayerHostComponent } from './youtube-player-host.component';

@Component({
  selector: 'app-inline-video-player',
  imports: [MatButtonModule, YouTubePlayerHostComponent],
  providers: [PlaybackQueueService, PlaybackService],
  template: `
    @if (!local.video()) {
      <button mat-stroked-button type="button" (click)="open()">Load YouTube player</button>
      <a mat-button href="https://policies.google.com/privacy" target="_blank" rel="noopener">Google Privacy Policy</a>
    } @else {
      @if (local.embed(); as request) {
        <app-youtube-player-host [request]="request" [insideDialog]="true" />
      }
      @if (local.error()) { <p class="feedback error" role="alert">{{ local.error() }}</p> }
      @else if (!local.ready()) { <p role="status">{{ local.status() }}</p> }
    }`
})
export class InlineVideoPlayerComponent implements OnDestroy {
  readonly videoId = input.required<string>();
  readonly managed = input(false);
  readonly local = inject(PlaybackService);
  private readonly persistent = inject(PlaybackService, {skipSelf: true});
  private release?: () => void;

  open() {
    this.release ??= this.persistent.suspendForInline();
    void this.local.request({id: this.videoId(), title: 'YouTube video', managed: this.managed()});
  }
  ngOnDestroy() { this.local.close(); this.release?.(); }
}
