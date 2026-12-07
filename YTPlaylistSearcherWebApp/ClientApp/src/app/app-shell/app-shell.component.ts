import { PlaybackService } from '../playback/playback.service';
import { savedPlaybackWidth } from '../playback/playback-panel-width';
import { DOCUMENT } from '@angular/common';
import { Dialog, DialogRef } from '@angular/cdk/dialog';
import { BreakpointObserver } from '@angular/cdk/layout';
import { Overlay } from '@angular/cdk/overlay';
import { Component, DestroyRef, TemplateRef, computed, effect, inject, input, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, PRIMARY_OUTLET, Router } from '@angular/router';
import { AuthGuard } from '../AuthGuard';
import { AppearanceService } from '../services/appearance.service';

const mobileNavigation = '(max-width: 767px)';
const sidebarKey = 'ytps.sidebar';

@Component({
  standalone: false,
  selector: 'app-shell',
  templateUrl: './app-shell.component.html',
  styleUrls: ['./app-shell.component.css']
})
export class AppShellComponent {
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthGuard);
  private readonly dialog = inject(Dialog);
  private readonly overlay = inject(Overlay);
  private readonly breakpoints = inject(BreakpointObserver);
  private readonly destroyRef = inject(DestroyRef);
  private readonly mobileTemplate = viewChild<TemplateRef<unknown>>('mobileNavigation');
  private readonly currentUrl = signal(this.router.url);
  private drawer?: DialogRef;
  private readonly routeSegment = computed(() =>
    this.router.parseUrl(this.currentUrl()).root.children[PRIMARY_OUTLET]?.segments[0]?.path ?? '');

  readonly session = this.auth.session;
  readonly themes = [{value: 'system', label: 'System'}, {value: 'light', label: 'Light'}, {value: 'dark', label: 'Dark'}];
  readonly appearance = inject(AppearanceService);
  readonly isLoggedIn = input(false);
  readonly authenticated = computed(() => this.isLoggedIn() && this.routeSegment() !== 'loggedout');
  readonly collapsed = signal(this.loadCollapsed());
  readonly drawerOpen = signal(false);
  readonly destinations = [
    { path: '/search', label: 'Search', icon: 'search' },
    { path: '/my-playlists', label: 'My Playlists', icon: 'playlists' },
    { path: '/discover', label: 'Discover', icon: 'discover' },
    { path: '/shared', label: 'Shared', icon: 'shared' }
  ];
  readonly activePath = computed(() => this.routeSegment() ? '/' + this.routeSegment() : '/search');
  readonly pageTitle = computed(() =>
    this.destinations.find(item => item.path === this.activePath())?.label ??
    (this.routeSegment() === 'settings' ? 'Account settings' : this.routeSegment() === 'profile' ? 'Profile' : 'Playlist Search'));

  readonly playback = inject(PlaybackService);
  readonly playbackPanelWidth = signal(this.initialPlaybackWidth());

  private initialPlaybackWidth() {
    try { return savedPlaybackWidth(this.document.defaultView?.localStorage.getItem('ytps.playback-width') ?? null); }
    catch { return 512; }
  }

  resizePlayback(event: {width: number; save: boolean}) {
    this.playbackPanelWidth.set(event.width);
    if (event.save) {
      try { this.document.defaultView?.localStorage.setItem('ytps.playback-width', String(event.width)); }
      catch { /* The panel retains its in-memory width. */ }
    }
  }

  closePlayback() {
    this.playback.close();
    this.document.getElementById('main-content')?.focus({preventScroll: true});
  }

  readonly signingOut = signal(false);
  readonly logoutError = signal('');

  constructor() {
    effect(() => {
      const sidebar = this.collapsed() ? 64 : 240;
      this.document.documentElement.style.setProperty('--dialog-player-reserve',
        `clamp(380px, ${this.playbackPanelWidth()}px, min(720px, calc(100vw - ${sidebar}px - 440px)))`);
    });
    effect(() => {
      if (!this.authenticated() && (this.playback.video() || this.playback.queue.playlist())) this.playback.close();
    });
    this.router.events.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(event => {
      if (event instanceof NavigationEnd) {
        this.currentUrl.set(event.urlAfterRedirects);
        this.closeDrawer();
      }
    });
    this.breakpoints.observe(mobileNavigation).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(state => {
      if (!state.matches) this.closeDrawer();
    });
    this.destroyRef.onDestroy(() => this.closeDrawer());
  }

  toggleDesktopSidebar(): void {
    const next = !this.collapsed();
    this.collapsed.set(next);
    try { this.document.defaultView?.localStorage.setItem(sidebarKey, next ? 'collapsed' : 'expanded'); }
    catch { /* The current tab still uses the chosen layout. */ }
  }

  openDrawer(): void {
    const template = this.mobileTemplate();
    if (!template || this.drawer || !this.authenticated() || !this.breakpoints.isMatched(mobileNavigation)) return;
    this.drawer = this.dialog.open(template, {
      ariaLabel: 'Navigation',
      ariaModal: true,
      autoFocus: 'first-tabbable',
      restoreFocus: true,
      width: 'min(19rem, calc(100vw - 3rem))',
      maxWidth: '100vw',
      height: '100dvh',
      positionStrategy: this.overlay.position().global().start().top(),
      scrollStrategy: this.overlay.scrollStrategies.block()
    });
    this.drawerOpen.set(true);
    this.drawer.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.drawer = undefined;
      this.drawerOpen.set(false);
    });
  }

  closeDrawer(): void {
    this.drawer?.close();
  }

  navigateFromDrawer(event: MouseEvent, mobile: boolean): void {
    if (mobile && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) this.closeDrawer();
  }

  skipToMain(event: Event, main: HTMLElement): void {
    event.preventDefault();
    main.focus();
    main.scrollIntoView({ block: 'start' });
  }

  async logout(): Promise<void> {
    if (this.signingOut()) return;
    this.signingOut.set(true);
    this.logoutError.set('');
    try {
      if (await this.auth.signOut()) await this.router.navigate(['/loggedout']);
      else this.logoutError.set('Could not log out. Try again.');
    } finally {
      this.signingOut.set(false);
    }
  }

  private loadCollapsed(): boolean {
    try { return this.document.defaultView?.localStorage.getItem(sidebarKey) === 'collapsed'; }
    catch { return false; }
  }
}
