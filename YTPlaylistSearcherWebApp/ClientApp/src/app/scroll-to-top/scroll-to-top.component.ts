import { ChangeDetectionStrategy, Component, HostListener, Inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';

@Component({
  standalone: false,
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-scroll-to-top',
  templateUrl: './scroll-to-top.component.html',
  styleUrls: ['./scroll-to-top.component.css']
})
export class ScrollToTopComponent {
  readonly visible = signal(false);

  constructor(@Inject(DOCUMENT) private dom: Document) {
    this.updateVisibility();
  }

  @HostListener('window:scroll')
  updateVisibility() {
    this.visible.set((this.dom.scrollingElement?.scrollTop ?? 0) >= 400);
  }

  scroll() {
    this.dom.getElementById('main-content')?.focus({ preventScroll: true });
    (this.dom.scrollingElement ?? this.dom.documentElement).scrollTop = 0;
    this.updateVisibility();
  }
}

