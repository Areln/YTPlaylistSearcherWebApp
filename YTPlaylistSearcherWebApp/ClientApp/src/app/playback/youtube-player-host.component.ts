import { DOCUMENT } from '@angular/common';
import { AfterViewInit, Component, effect, ElementRef, inject, input, isDevMode, OnDestroy, signal, viewChild } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { PlaybackService } from './playback.service';
import { YouTubePlayer, YouTubePlayerApiLoader } from './youtube-player-api';

@Component({
  selector: 'app-youtube-player-host',
  template: `
    <div #surface class="surface">
      @if (source(); as url) {
        <iframe #frame [src]="url" [title]="'YouTube player · ' + (service.video()?.title ?? 'Video')" [class.obstructed]="obstructed()"
                referrerpolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; fullscreen" allowfullscreen></iframe>
      }
    </div>`,
  styles: `
    :host { display: block; min-width: 0; }
    .surface { position: relative; aspect-ratio: 16 / 9; min-height: 200px; background: var(--sidebar); }
    iframe { position: absolute; inset: 0; display: block; min-width: 200px; width: 100%; height: 100%; min-height: 200px; border: 0; }
    iframe.obstructed { visibility: hidden; }
  `
})
export class YouTubePlayerHostComponent implements AfterViewInit, OnDestroy {
  readonly request = input.required<{id: string; generation: number}>();
  readonly insideDialog = input(false);
  readonly service = inject(PlaybackService);
  private readonly api = inject(YouTubePlayerApiLoader);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly document = inject(DOCUMENT);
  private readonly surface = viewChild.required<ElementRef<HTMLElement>>('surface');
  private readonly frame = viewChild<ElementRef<HTMLIFrameElement>>('frame');
  readonly source = signal<ReturnType<DomSanitizer['bypassSecurityTrustResourceUrl']> | null>(null);
  readonly obstructed = signal(false);
  private resize?: ResizeObserver;
  private intersection?: IntersectionObserver;
  private mutations?: MutationObserver;
  private player?: YouTubePlayer;
  private timeout?: ReturnType<typeof setTimeout>;
  private destroyed = false;
  private inView = false;
  private initialized = false;
  private updateFrame = 0;
  private lastReasons = '';
  private debug = false;

  constructor() {
    effect(() => {
      this.service.competingPlayer();
      this.scheduleUpdate();
    });
  }

  ngAfterViewInit() {
    if (isDevMode()) {
      try { this.debug = this.document.defaultView?.sessionStorage.getItem('ytps.playback-debug') === '1'; }
      catch { /* Storage can be disabled. */ }
    }
    const node = this.surface().nativeElement;
    this.resize = new ResizeObserver(this.scheduleUpdate);
    this.resize.observe(node);
    this.intersection = new IntersectionObserver(([entry]) => {
      this.inView = entry.isIntersecting && entry.intersectionRatio > 0.5;
      this.scheduleUpdate();
    }, {threshold: [0, 0.51, 1]});
    this.intersection.observe(node);
    this.mutations = new MutationObserver(records => {
      if (records.some(record => (record.target as Element).closest?.('.cdk-overlay-container') ||
          [...record.addedNodes, ...record.removedNodes].some(node => node instanceof Element && node.matches('.cdk-overlay-container')))) {
        this.scheduleUpdate();
      }
    });
    this.mutations.observe(this.document.body, {childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style']});
    this.document.addEventListener('visibilitychange', this.update);
    this.document.addEventListener('fullscreenchange', this.update);
    this.document.addEventListener('scroll', this.scheduleUpdate, {capture: true, passive: true});
  }

  private scheduleUpdate = () => {
    if (!this.destroyed && !this.updateFrame) this.updateFrame = requestAnimationFrame(() => {
      this.updateFrame = 0;
      this.update();
    });
  };

  private update = () => {
    if (this.destroyed || !this.service.current(this.request().generation)) return;
    const node = this.surface().nativeElement;
    const fullscreen = this.document.fullscreenElement;
    const size = node.getBoundingClientRect();
    const desktop = this.document.defaultView?.matchMedia('(min-width: 1100px)').matches;
    const modal = !this.insideDialog() && !desktop &&
      !!this.document.querySelector('.cdk-overlay-backdrop-showing:not(.cdk-overlay-transparent-backdrop)');
    const reasons = [
      this.document.hidden && 'tab-hidden',
      (fullscreen ? !node.contains(fullscreen) : !this.inView) && 'out-of-view',
      (size.width < 200 || size.height < 200) && 'minimum-size',
      this.service.competingPlayer() && 'inline-player',
      (modal || !fullscreen && this.overlayIntersectsPlayer(node, size)) && 'overlay'
    ].filter(Boolean).join(' ');
    const blocked = !!reasons;
    if (reasons !== this.lastReasons) {
      this.lastReasons = reasons;
      if (this.debug) console.debug('[playback] visibility', reasons || 'visible');
    }
    this.service.setVisible(!blocked);
    this.obstructed.set(blocked);
    if (!blocked && !this.initialized) {
      this.initialized = true;
      void this.initialize();
    }
  };

  private overlayIntersectsPlayer(node: HTMLElement, player: DOMRect): boolean {
    // Transparent menu backdrops catch outside clicks. Only their visible panels can cover the video.
    const panes = Array.from(this.document.querySelectorAll('.cdk-overlay-pane'));
    const ownPane = panes.findIndex(pane => pane.contains(node));
    return panes.slice(ownPane + 1).some(pane => {
      const rect = pane.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 &&
        rect.left < player.right && rect.right > player.left &&
        rect.top < player.bottom && rect.bottom > player.top &&
        this.document.defaultView?.getComputedStyle(pane).visibility === 'visible';
    });
  }

  private async initialize() {
    const {id, generation} = this.request();
    const current = () => !this.destroyed && this.service.current(generation) && this.service.embed()?.generation === generation;
    try {
      const api = await this.api.load();
      if (!current()) return;
      if (this.obstructed()) { this.initialized = false; return; }
      this.service.initializing(generation);
      const params = new URLSearchParams({enablejsapi: '1', origin: this.document.location.origin,
        playsinline: '1', controls: '1', autoplay: '0'});
      this.source.set(this.sanitizer.bypassSecurityTrustResourceUrl('https://www.youtube-nocookie.com/embed/' + id + '?' + params));
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      const frame = this.frame()?.nativeElement;
      if (!current() || !frame) {
        if (current()) this.service.fail(generation, 'Could not initialize the YouTube player.');
        return;
      }
      this.timeout = setTimeout(() => {
        if (current()) this.service.fail(generation, 'The YouTube player did not become ready.');
      }, 12000);
      this.player = new api.Player(frame, {events: {
        onReady: ({target}) => {
          if (!current()) return;
          clearTimeout(this.timeout);
          this.service.attach(generation, target);
        },
        onStateChange: ({data}) => { if (current()) this.service.stateChanged(generation, data); },
        onError: ({data}) => {
          if (!current()) return;
          clearTimeout(this.timeout);
          this.service.playerFailed(generation, data);
        },
        onAutoplayBlocked: () => { if (current()) this.service.autoplayBlocked(generation); }
      }});
    } catch {
      if (current()) this.service.fail(generation, 'Could not load the YouTube player. Retry or watch on YouTube.');
    }
  }

  ngOnDestroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.updateFrame);
    clearTimeout(this.timeout);
    this.resize?.disconnect();
    this.intersection?.disconnect();
    this.mutations?.disconnect();
    this.document.removeEventListener('visibilitychange', this.update);
    this.document.removeEventListener('fullscreenchange', this.update);
    this.document.removeEventListener('scroll', this.scheduleUpdate, true);
    this.player?.destroy();
  }
}
