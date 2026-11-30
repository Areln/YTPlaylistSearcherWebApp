import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthGuard, BrowserSession } from '../AuthGuard';
import { ConnectionStateService, connectionNotice } from './connection-state.service';
import { YouTubeConnection, YouTubeService } from './youtube.service';

describe('ConnectionStateService', () => {
  const connected = { enabled: true, linked: true, connected: true };
  let session: ReturnType<typeof signal<BrowserSession | null>>;
  let youtube: jasmine.SpyObj<YouTubeService>;
  let store: ConnectionStateService;

  beforeEach(() => {
    session = signal<BrowserSession | null>({ userName: 'first' });
    youtube = jasmine.createSpyObj('YouTubeService', ['status', 'disconnect', 'authorize']);
    TestBed.configureTestingModule({ providers: [
      { provide: AuthGuard, useValue: { session } }, { provide: YouTubeService, useValue: youtube }
    ] });
    store = TestBed.inject(ConnectionStateService);
  });

  it('coalesces status reads and distinguishes a failed check from a disconnected account', async () => {
    youtube.status.and.rejectWith(new Error());
    const read = store.load();
    expect(store.load()).toBe(read);
    expect(store.state().kind).toBe('loading');
    await read;
    expect(store.state().kind).toBe('error');
    expect(youtube.status).toHaveBeenCalledTimes(1);
    youtube.status.and.resolveTo({ ...connected, connected: false });
    await store.load(true);
    expect(store.state()).toEqual({ kind: 'ready', status: { ...connected, connected: false } });
  });

  it('hides old account state immediately and ignores pending results after a new sign-in', async () => {
    let complete!: (status: YouTubeConnection) => void;
    youtube.status.and.returnValue(new Promise(resolve => complete = resolve));
    const old = store.load();
    session.set(null);
    expect(store.state().kind).toBe('idle');
    session.set({ userName: 'first' });
    youtube.status.and.resolveTo({ ...connected, connected: false });
    await store.load();
    complete(connected);
    await old;
    expect(store.state()).toEqual({ kind: 'ready', status: { ...connected, connected: false } });
  });

  it('only clears authorization after success and rechecks the stored status', async () => {
    youtube.status.and.resolveTo(connected);
    await store.load();
    youtube.disconnect.and.rejectWith(new Error('transport'));
    await expectAsync(store.disconnect()).toBeRejected();
    expect(store.state()).toEqual({ kind: 'ready', status: connected });
    youtube.disconnect.and.resolveTo(undefined);
    youtube.status.and.resolveTo({ ...connected, connected: false });
    expect(await store.disconnect()).toBeTrue();
    expect(store.state()).toEqual({ kind: 'ready', status: { ...connected, connected: false } });
    expect(youtube.status).toHaveBeenCalledTimes(2);
    session.set(null);
    expect(store.state().kind).toBe('idle');
  });

  it('keeps confirmed disconnect separate from a failed status refresh', async () => {
    youtube.status.and.resolveTo(connected);
    await store.load();
    youtube.disconnect.and.resolveTo(undefined);
    youtube.status.and.rejectWith(new Error());
    expect(await store.disconnect()).toBeTrue();
    const state = store.state();
    expect(state.kind).toBe('ready');
    if (state.kind === 'ready') {
      expect(state.status.connected).toBeFalse();
      expect(state.status.linked).toBeTrue();
      expect(state.refreshError).toBeTruthy();
    }
  });

  it('matches OAuth success feedback to the actual saved state', () => {
    expect(connectionNotice('connected', { kind: 'idle' })).toBeUndefined();
    expect(connectionNotice('connected', { kind: 'ready', status: { ...connected, connected: false } })).toBeUndefined();
    expect(connectionNotice('connected', { kind: 'ready', status: connected })?.tone).toBe('success');
    expect(connectionNotice('cancelled', { kind: 'idle' })?.tone).toBe('warning');
  });
});
