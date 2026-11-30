import { Component, Input } from '@angular/core';

@Component({
  selector: 'app-thumbnail-preview',
  template: `
    <span class="preview" [class.mosaic]="visibleUrls.length > 1" [class.three]="visibleUrls.length === 3" aria-hidden="true">
      @for (url of visibleUrls; track url) {
        <img [src]="url" alt="" loading="lazy" (error)="failedUrls.add(url)">
      } @empty {
        <span class="placeholder"></span>
      }
    </span>
  `,
  styles: `
    :host { display: block; min-width: 0; }
    .preview {
      display: grid;
      aspect-ratio: var(--thumb-ratio);
      overflow: hidden;
      border-radius: inherit;
      background: var(--surface-selected);
    }
    .mosaic { grid-template: repeat(2, minmax(0, 1fr)) / repeat(2, minmax(0, 1fr)); gap: 2px; }
    .mosaic:has(img:nth-child(2):last-child) { grid-template-rows: minmax(0, 1fr); }
    .three img:first-child { grid-row: span 2; }
    img { display: block; width: 100%; height: 100%; min-height: 0; object-fit: cover; }
    .placeholder { display: grid; place-items: center; }
    .placeholder::after {
      content: "";
      border-block: 9px solid transparent;
      border-inline-start: 14px solid var(--accent);
    }
  `
})
export class ThumbnailPreviewComponent {
  @Input() urls: readonly string[] = [];
  protected readonly failedUrls = new Set<string>();

  get visibleUrls(): string[] {
    return [...new Set(this.urls)].filter(url => url && !this.failedUrls.has(url)).slice(0, 4);
  }
}
