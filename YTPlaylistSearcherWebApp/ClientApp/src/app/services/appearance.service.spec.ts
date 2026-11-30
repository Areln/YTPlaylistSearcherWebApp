import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AppearanceService } from './appearance.service';

@Component({ template: '' })
class EmptyPage {}

describe('AppearanceService', () => {
  const key = 'ytps.appearance';
  let system: EventTarget & { matches: boolean };
  let previous: string | null;
  let previousAttribute: string | null;

  beforeEach(() => {
    previous = localStorage.getItem(key);
    previousAttribute = document.documentElement.getAttribute('data-appearance');
    localStorage.removeItem(key);
    system = Object.assign(new EventTarget(), { matches: false });
    spyOn(window, 'matchMedia').and.returnValue(system as MediaQueryList);
  });

  afterEach(() => {
    if (previous === null) localStorage.removeItem(key);
    else localStorage.setItem(key, previous);

    if (previousAttribute === null) document.documentElement.removeAttribute('data-appearance');
    else document.documentElement.setAttribute('data-appearance', previousAttribute);
  });

  function changeSystem(matches: boolean) {
    system.matches = matches;
    system.dispatchEvent(new MediaQueryListEvent('change', { matches }));
  }

  it('defaults to System and follows system appearance changes', () => {
    const appearance = TestBed.inject(AppearanceService);
    expect(appearance.preference()).toBe('system');
    expect(appearance.resolved()).toBe('light');
    expect(document.documentElement.dataset['appearance']).toBe('system');
    changeSystem(true);
    expect(appearance.resolved()).toBe('dark');
    changeSystem(false);
    expect(appearance.resolved()).toBe('light');
  });

  it('applies and persists explicit Dark and Light selections', () => {
    const appearance = TestBed.inject(AppearanceService);
    appearance.setPreference('dark');
    expect(localStorage.getItem(key)).toBe('dark');
    expect(document.documentElement.dataset['appearance']).toBe('dark');
    expect(getComputedStyle(document.documentElement).colorScheme).toBe('dark');
    changeSystem(false);
    expect(appearance.resolved()).toBe('dark');

    appearance.setPreference('light');
    changeSystem(true);
    expect(localStorage.getItem(key)).toBe('light');
    expect(getComputedStyle(document.documentElement).colorScheme).toBe('light');
    expect(appearance.resolved()).toBe('light');

    appearance.setPreference('system');
    expect(localStorage.getItem(key)).toBe('system');
    expect(appearance.resolved()).toBe('dark');
  });

  it('restores the saved preference even when the browser prefers a different theme', () => {
    localStorage.setItem(key, 'dark');
    const appearance = TestBed.inject(AppearanceService);
    expect(appearance.resolved()).toBe('dark');
    expect(document.documentElement.dataset['appearance']).toBe('dark');
  });

  it('falls back to System after reading an invalid value', () => {
    localStorage.setItem(key, 'sepia');
    system.matches = true;
    const appearance = TestBed.inject(AppearanceService);
    expect(appearance.preference()).toBe('system');
    expect(appearance.resolved()).toBe('dark');
    appearance.setPreference('invalid');
    expect(appearance.preference()).toBe('system');
  });

  it('still applies a selection when storage is unavailable', () => {
    const read = spyOn(Storage.prototype, 'getItem').and.throwError('Blocked');
    const write = spyOn(Storage.prototype, 'setItem').and.throwError('Blocked');
    const appearance = TestBed.inject(AppearanceService);
    expect(appearance.preference()).toBe('system');
    appearance.setPreference('dark');
    expect(appearance.resolved()).toBe('dark');
    read.and.callThrough();
    write.and.callThrough();
  });

  it('keeps the selected theme across Angular route changes', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([
        { path: 'first', component: EmptyPage },
        { path: 'second', component: EmptyPage }
      ])]
    });
    const appearance = TestBed.inject(AppearanceService);
    appearance.setPreference('dark');
    const harness = await RouterTestingHarness.create('/first');
    await harness.navigateByUrl('/second');
    expect(TestBed.inject(AppearanceService)).toBe(appearance);
    expect(document.documentElement.dataset['appearance']).toBe('dark');
    expect(appearance.resolved()).toBe('dark');
  });
});
