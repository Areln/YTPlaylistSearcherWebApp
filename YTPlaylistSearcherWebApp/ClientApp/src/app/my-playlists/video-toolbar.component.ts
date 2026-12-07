import { Component, computed, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { ManagedPlaylistItem } from '../services/managed-playlist';
import { channelOptions, defaultVideoCriteria, invalidVideoRange, VideoCriteria, videoSortOptions } from './managed-video-view';

@Component({
  selector: 'app-video-toolbar',
  imports: [FormsModule, MatButtonModule],
  templateUrl: './video-toolbar.component.html',
  styleUrl: './video-toolbar.component.css'
})
export class VideoToolbarComponent {
  readonly criteria = input.required<VideoCriteria>();
  readonly items = input.required<readonly ManagedPlaylistItem[]>();
  readonly complete = input.required<boolean>();
  readonly changed = output<VideoCriteria>();
  readonly options = computed(() => channelOptions(this.items(), this.criteria().channel));
  readonly uniqueLibrary = input(false);
  readonly library = input(false);
  readonly sorts = computed(() => videoSortOptions.filter(option => !this.uniqueLibrary() || !option[0].startsWith('added')));
  readonly invalidRange = invalidVideoRange;
  readonly dateFields = [
    ['addedFrom', 'Added from'], ['addedTo', 'Added through'],
    ['publishedFrom', 'Published from'], ['publishedTo', 'Published through']
  ] as const;
  readonly activeFilters = computed(() => {
    const c = this.criteria();
    return [c.channel, c.status, c.addedFrom, c.addedTo, c.publishedFrom, c.publishedTo].filter(Boolean).length;
  });

  set<K extends keyof VideoCriteria>(key: K, value: VideoCriteria[K]) {
    this.changed.emit({...this.criteria(), [key]: value});
  }

  clearFilters() {
    this.changed.emit({...defaultVideoCriteria, query: this.criteria().query, sort: this.criteria().sort});
  }

  reset(field: HTMLInputElement, panel: HTMLDetailsElement) {
    this.changed.emit({...defaultVideoCriteria});
    panel.open = false;
    field.focus();
  }
}
