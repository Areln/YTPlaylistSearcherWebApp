import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList } from '@angular/cdk/drag-drop';
import { DOCUMENT } from '@angular/common';
import { Component, ElementRef, inject, input, output } from '@angular/core';
import { ThumbnailPreviewComponent } from '../shared/thumbnail-preview.component';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { AuthGuard } from '../AuthGuard';
import { MetadataDialogData, PlaylistMetadataDialog } from '../my-playlists/playlist-dialogs';
import { apiError } from '../services/api-error';
import { ConnectionStateService } from '../services/connection-state.service';
import { PlaybackService } from './playback.service';
import { YouTubePlayerHostComponent } from './youtube-player-host.component';

import { playbackWidth } from './playback-panel-width';
import { captureQueue, QueueExportService } from './queue-export.service';

@Component({
  selector: 'app-playback-panel',
  imports: [CdkDrag, CdkDragHandle, CdkDropList, ThumbnailPreviewComponent, MatButtonModule, YouTubePlayerHostComponent],
  templateUrl: './playback-panel.component.html',
  styleUrl: './playback-panel.component.css'
})
export class PlaybackPanelComponent {
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly document = inject(DOCUMENT);
  private readonly dialog = inject(MatDialog);
  private readonly auth = inject(AuthGuard);
  private readonly connections = inject(ConnectionStateService);
  readonly exports = inject(QueueExportService);
  readonly playback = inject(PlaybackService);
  readonly queue = this.playback.queue;
  readonly widthChanged = output<{width: number; save: boolean}>();
  readonly closed = output<void>();
  readonly collapsed = input(false);
  private drag?: {x: number; width: number; pointer: number};

  get currentWidth() { return Math.round(this.host.nativeElement.getBoundingClientRect().width); }
  get maximum() {
    return playbackWidth(720, this.document.documentElement.clientWidth - (this.collapsed() ? 64 : 240) - 440);
  }

  resizeKey(event: KeyboardEvent) {
    const value = event.key === 'Home' ? 380 : event.key === 'End' ? this.maximum :
      event.key === 'ArrowLeft' ? this.currentWidth + 16 : event.key === 'ArrowRight' ? this.currentWidth - 16 : null;
    if (value === null) return;
    event.preventDefault();
    this.widthChanged.emit({width: playbackWidth(value, this.maximum), save: true});
  }

  start(event: PointerEvent) {
    if (event.button !== 0) return;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.drag = {x: event.clientX, width: this.currentWidth, pointer: event.pointerId};
  }

  move(event: PointerEvent) {
    if (this.drag?.pointer === event.pointerId) {
      this.widthChanged.emit({width: playbackWidth(this.drag.width + this.drag.x - event.clientX, this.maximum), save: false});
    }
  }

  stop(event: PointerEvent) {
    if (this.drag?.pointer !== event.pointerId) return;
    this.move(event);
    this.drag = undefined;
    this.widthChanged.emit({width: playbackWidth(this.currentWidth, this.maximum), save: true});
  }

  time(seconds: number) {
    const value = Math.max(0, Math.floor(seconds));
    return Math.floor(value / 60) + ':' + String(value % 60).padStart(2, '0');
  }

  drop(event: CdkDragDrop<unknown>) { this.queue.move(event.item.data, event.currentIndex); }

  saveQueue() {
    const session = this.auth.session();
    if (!session || this.exports.busy() || this.exports.progress()?.creationUncertain) return;
    const snapshot = captureQueue(this.queue);
    if (!snapshot.entries.some(entry => entry.id)) return;
    let message = '';
    void this.connections.load();
    const data: MetadataDialogData = {
      error: () => message,
      needsRefresh: () => false,
      verify: async () => false,
      save: async (input, ids = [], created = () => {}) => {
        message = '';
        const saved = await this.exports.start(input, ids, created);
        if (!saved && this.auth.session() === session)
          message = this.exports.progress()?.message ?? 'Could not start the export. Check your YouTube connection.';
        return saved;
      },
      queueExport: {
        snapshot,
        active: () => this.auth.session() === session,
        connected: () => {
          const state = this.connections.state();
          return state.kind === 'ready' && state.status.connected;
        },
        connecting: () => this.connections.busy() || this.connections.state().kind === 'loading',
        connect: () => { void this.connections.authorize('youtube', 'playlists').catch(error => { message = apiError(error).message; }); },
        cancel: () => this.exports.cancel()
      }
    };
    this.dialog.open(PlaylistMetadataDialog, {data, disableClose: true, width: '36rem', maxWidth: 'calc(100vw - 2rem)',
      ariaDescribedBy: 'playlist-dialog-description'});
  }

  showCurrent(list: HTMLElement) {
    const current = list.querySelector<HTMLElement>('[aria-current="true"]');
    if (!current) return;
    list.scrollTop += current.getBoundingClientRect().top - list.getBoundingClientRect().top;
    current.focus({preventScroll: true});
  }
}
