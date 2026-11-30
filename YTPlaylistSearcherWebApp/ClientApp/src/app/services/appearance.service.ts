import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';

export type AppearancePreference = 'system' | 'light' | 'dark';
const storageKey = 'ytps.appearance';

@Injectable({ providedIn: 'root' })
export class AppearanceService {
  private readonly document = inject(DOCUMENT);
  private readonly window = this.document.defaultView;
  private readonly media = this.window?.matchMedia?.('(prefers-color-scheme: dark)');
  private readonly systemDark = signal(this.media?.matches ?? false);
  private readonly selected = signal<AppearancePreference>('system');
  readonly preference = this.selected.asReadonly();
  readonly resolved = computed(() => {
    const preference = this.selected();
    return preference === 'system' ? this.systemDark() ? 'dark' : 'light' : preference;
  });

  constructor() {
    let saved: string | null = null;
    try { saved = this.window?.localStorage.getItem(storageKey) ?? null; }
    catch { /* Storage can be unavailable in restricted browsing contexts. */ }
    this.apply(saved === 'light' || saved === 'dark' ? saved : 'system');

    const update = (event: MediaQueryListEvent) => this.systemDark.set(event.matches);
    this.media?.addEventListener('change', update);
    inject(DestroyRef).onDestroy(() => this.media?.removeEventListener('change', update));
  }

  setPreference(value: string): void {
    if (value !== 'system' && value !== 'light' && value !== 'dark') return;
    this.apply(value);
    try { this.window?.localStorage.setItem(storageKey, value); }
    catch { /* The current selection still applies in this tab. */ }
  }

  private apply(value: AppearancePreference): void {
    this.selected.set(value);
    this.document.documentElement.dataset['appearance'] = value;
  }
}
