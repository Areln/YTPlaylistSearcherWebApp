import { PlaybackService } from '../playback/playback.service';
import { PlaybackPanelComponent } from '../playback/playback-panel.component';
import { QueueExportProgressComponent } from '../playback/queue-export-progress.component';
import { QueueExportService } from '../playback/queue-export.service';
import { CommonModule } from '@angular/common';
import { DialogModule } from '@angular/cdk/dialog';
import { BreakpointObserver, BreakpointState } from '@angular/cdk/layout';
import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatButtonModule } from '@angular/material/button';
import { MatMenuModule } from '@angular/material/menu';
import { MatDividerModule } from '@angular/material/divider';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Router, RouterModule, provideRouter } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { AuthGuard } from '../AuthGuard';
import { ScrollToTopComponent } from '../scroll-to-top/scroll-to-top.component';
import { AppearanceService } from '../services/appearance.service';
import { AppShellComponent } from './app-shell.component';

@Component({ template: '' })
class EmptyPage {}

describe('AppShellComponent', () => {
  const sidebarKey = 'ytps.sidebar';
  const appearanceKey = 'ytps.appearance';
  let oldSidebar: string | null;
  let oldAppearance: string | null;
  let oldTheme: string | undefined;
  let mobile: BehaviorSubject<BreakpointState>;
  let fixture: ComponentFixture<AppShellComponent>;

  beforeEach(() => {
    oldSidebar = localStorage.getItem(sidebarKey);
    oldAppearance = localStorage.getItem(appearanceKey);
    oldTheme = document.documentElement.dataset['appearance'];
    localStorage.removeItem(sidebarKey);
    mobile = new BehaviorSubject<BreakpointState>({ matches: false, breakpoints: {} });

    TestBed.configureTestingModule({
      declarations: [AppShellComponent, ScrollToTopComponent],
      imports: [PlaybackPanelComponent, QueueExportProgressComponent, CommonModule, RouterModule, DialogModule, MatButtonModule, MatTooltipModule, MatMenuModule, MatDividerModule],
      providers: [
        provideRouter([
          { path: '', component: EmptyPage },
          { path: 'search/:id', component: EmptyPage },
          { path: 'discover', component: EmptyPage },
          { path: 'settings', component: EmptyPage },
          { path: 'loggedout', component: EmptyPage }
        ]),
        { provide: PlaybackService, useValue: { video: signal(null), queue: {playlist: signal(null)} } },
        { provide: QueueExportService, useValue: { progress: signal(undefined) } },
        { provide: AuthGuard, useValue: { session: signal({ userName: 'example' }), signOut: async () => true } },
        { provide: BreakpointObserver, useValue: {
          observe: () => mobile,
          isMatched: () => mobile.value.matches
        } }
      ]
    });
  });

  afterEach(() => {
    fixture?.destroy();
    if (oldSidebar === null) localStorage.removeItem(sidebarKey);
    else localStorage.setItem(sidebarKey, oldSidebar);
    if (oldAppearance === null) localStorage.removeItem(appearanceKey);
    else localStorage.setItem(appearanceKey, oldAppearance);
    if (oldTheme === undefined) delete document.documentElement.dataset['appearance'];
    else document.documentElement.dataset['appearance'] = oldTheme;
  });

  function render(loggedIn = true) {
    fixture = TestBed.createComponent(AppShellComponent);
    fixture.componentRef.setInput('isLoggedIn', loggedIn);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('renders an authenticated workspace and derives the active destination from a playlist deep link', async () => {
    const page = render();
    expect(page.querySelectorAll('.primary-nav a').length).toBe(4);
    expect(page.querySelector('main')).not.toBeNull();
    await TestBed.inject(Router).navigateByUrl('/search/PL-test');
    fixture.detectChanges();
    expect(page.querySelector('[aria-current="page"]')?.getAttribute('aria-label')).toBe('Search');
    expect(page.querySelector('.page-context')?.textContent).toBe('Search');
  });

  it('keeps sign-in navigation simple and shows appearance to signed-out users', async () => {
    const page = render(false);
    expect(page.querySelector('.desktop-sidebar')).toBeNull();
    expect(page.querySelector('.menu-trigger')).toBeNull();
    expect(page.querySelector('#site-appearance')).not.toBeNull();
    fixture.componentRef.setInput('isLoggedIn', true);
    await TestBed.inject(Router).navigateByUrl('/loggedout');
    fixture.detectChanges();
    expect(page.querySelector('.desktop-sidebar')).toBeNull();
  });

  it('collapses and expands the sidebar with usable names and persists independently of theme', () => {
    localStorage.setItem(appearanceKey, 'dark');
    const page = render();
    const toggle = page.querySelector<HTMLButtonElement>('.sidebar-toggle')!;
    toggle.click();
    fixture.detectChanges();
    expect(page.querySelector('.shell')?.classList.contains('collapsed')).toBeTrue();
    expect(localStorage.getItem(sidebarKey)).toBe('collapsed');
    expect(toggle.getAttribute('aria-label')).toBe('Expand sidebar');
    expect(page.querySelector('[aria-current="page"]')?.getAttribute('aria-label')).toBe('Search');
    expect(TestBed.inject(AppearanceService).preference()).toBe('dark');

    toggle.click();
    fixture.detectChanges();
    expect(page.querySelector('.collapsed')).toBeNull();
    expect(localStorage.getItem(sidebarKey)).toBe('expanded');
  });

  for (const [stored, collapsed] of [['collapsed', true], ['unknown', false]] as const) {
    it(`restores the sidebar preference safely for "${stored}"`, () => {
      localStorage.setItem(sidebarKey, stored);
      const page = render();
      expect(page.querySelector('.shell')?.classList.contains('collapsed')).toBe(collapsed);
    });
  }

  it('opens mobile navigation and closes it when a destination is selected', async () => {
    mobile.next({ matches: true, breakpoints: {} });
    localStorage.setItem(sidebarKey, 'collapsed');
    const page = render();
    page.querySelector<HTMLButtonElement>('.menu-trigger')!.click();
    fixture.detectChanges();
    expect(document.querySelector('.mobile-drawer [aria-current="page"]')?.getAttribute('aria-label')).toBe('Search');
    document.querySelector<HTMLAnchorElement>('.mobile-drawer a[href="/discover"]')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(document.querySelector('.mobile-drawer')).toBeNull();
    expect(page.querySelector('.page-context')?.textContent).toBe('Discover');
    expect(localStorage.getItem(sidebarKey)).toBe('collapsed');
  });

  it('closes the mobile drawer when the viewport returns to desktop', () => {
    mobile.next({ matches: true, breakpoints: {} });
    render();
    fixture.componentInstance.openDrawer();
    expect(fixture.componentInstance.drawerOpen()).toBeTrue();
    mobile.next({ matches: false, breakpoints: {} });
    expect(fixture.componentInstance.drawerOpen()).toBeFalse();
  });

  it('opens the account menu and navigates directly to Connections', async () => {
    const page = render();
    page.querySelector<HTMLButtonElement>('.account-trigger')!.click();
    fixture.detectChanges();
    expect(document.querySelector('.account-identity')?.textContent).toBe('example');
    document.querySelector<HTMLAnchorElement>('.mat-mdc-menu-panel a[href*="connections"]')!.click();
    await fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/settings?section=connections');
  });
});
