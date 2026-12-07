import { ManagedCollection, ManagedPlaylist, ManagedPlaylistItem } from '../services/managed-playlist';
import { YouTubeService } from '../services/youtube.service';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthGuard, BrowserSession } from '../AuthGuard';
import { ConnectionState, ConnectionStateService } from '../services/connection-state.service';
import { PlaybackEligibilityService } from './playback-eligibility.service';
import { PlaybackService, playerError } from './playback.service';
import { playbackWidth, savedPlaybackWidth } from './playback-panel-width';
import { YouTubePlayer, YouTubePlayerApiLoader } from './youtube-player-api';

describe('Persistent YouTube playback', () => {
  const video = {id: 'abcdefghijk', title: 'Sample', managed: true};
  let service: PlaybackService;
  let gate: jasmine.SpyObj<PlaybackEligibilityService>;
  let session: ReturnType<typeof signal<BrowserSession | null>>;
  let connection: ReturnType<typeof signal<ConnectionState>>;
  let player: jasmine.SpyObj<YouTubePlayer>;

  beforeEach(() => {
    session = signal<BrowserSession | null>({userName: 'example'});
    connection = signal<ConnectionState>({kind: 'ready', status: {enabled: true, linked: true, connected: true}});
    gate = jasmine.createSpyObj('eligibility', ['check']);
    player = jasmine.createSpyObj('player', ['cueVideoById', 'playVideo', 'pauseVideo', 'seekTo', 'setVolume', 'getVolume',
      'mute', 'unMute', 'isMuted', 'getDuration', 'getPlayerState', 'getCurrentTime', 'destroy']);
    player.getDuration.and.returnValue(125);
    player.getCurrentTime.and.returnValue(15);
    player.getVolume.and.returnValue(50);
    player.isMuted.and.returnValue(false);
    TestBed.configureTestingModule({providers: [
      {provide: AuthGuard, useValue: {session}}, {provide: ConnectionStateService, useValue: {state: connection}},
      {provide: PlaybackEligibilityService, useValue: gate}, {provide: YouTubeService, useValue: {}}
    ]});
    service = TestBed.inject(PlaybackService);
  });

  it('opens only for a validated eligible video and never autoplays on readiness', async () => {
    gate.check.and.resolveTo(true);
    await service.request({...video, id: 'bad/id'});
    expect(gate.check).not.toHaveBeenCalled();
    await service.request(video);
    service.attach(service.embed()!.generation, player);
    expect(service.status()).toBe('Ready');
    expect(player.playVideo).not.toHaveBeenCalled();
    await service.request(video);
    expect(gate.check).toHaveBeenCalledTimes(1);
  });

  it('gates play on visibility and synchronizes official state and controls', async () => {
    gate.check.and.resolveTo(true);
    await service.request(video);
    const generation = service.embed()!.generation;
    service.attach(generation, player);
    service.play();
    expect(player.playVideo).not.toHaveBeenCalled();
    service.setVisible(true);
    service.play();
    expect(service.status()).toBe('Ready');
    service.stateChanged(generation, 1);
    expect(service.status()).toBe('Playing');
    service.seek(500);
    service.volume(60);
    service.toggleMute();
    expect(player.seekTo).toHaveBeenCalledWith(125, true);
    expect(player.setVolume).toHaveBeenCalledWith(60);
    expect(player.mute).toHaveBeenCalled();
    service.setVisible(false);
    expect(player.pauseVideo).toHaveBeenCalled();
    service.autoplayBlocked(generation);
    expect(service.status()).toContain('blocked');
    service.close();
    expect(service.metrics()).toBeNull();
  });

  it('cues an idle insertion and lets Play now replace a mixed queue without restarting the current video', async () => {
    gate.check.and.resolveTo(true);
    const publicVideo = {...video, managed: false};
    service.action('append', publicVideo);
    await Promise.resolve();
    const generation = service.embed()!.generation;
    service.setVisible(true);
    service.attach(generation, player);
    expect(player.playVideo).not.toHaveBeenCalled();
    service.stateChanged(generation, 1);
    service.action('next', {...video, occurrence: 'playlist:item'});
    service.action('append', publicVideo);
    expect(service.queue.order().length).toBe(3);
    expect(service.queue.hasPrivateEntries()).toBeTrue();
    expect(service.playingLabel(video.id, 'playlist:item')).toBe('');
    service.action('now', publicVideo);
    expect(service.queue.order().length).toBe(1);
    expect(service.queue.hasPrivateEntries()).toBeFalse();
    expect(service.embed()?.generation).toBe(generation);
    expect(player.cueVideoById).not.toHaveBeenCalled();
    service.close();
  });

  it('preserves the new selection when an older check resolves and fails closed', async () => {
    let finish!: (value: boolean) => void;
    gate.check.and.returnValue(new Promise(resolve => finish = resolve));
    const pending = service.request(video);
    gate.check.and.resolveTo(false);
    await service.request({...video, id: 'zyxwvutsrqp'});
    finish(true);
    await pending;
    expect(service.embed()).toBeNull();
    expect(service.video()?.id).toBe('zyxwvutsrqp');
    expect(service.error()).toContain('unavailable');
  });

  it('pauses once across overlapping suspensions and never resumes on release', async () => {
    gate.check.and.resolveTo(true);
    await service.request(video);
    const generation = service.embed()!.generation;
    service.attach(generation, player);
    service.setVisible(true);
    service.stateChanged(generation, 1);
    const first = service.suspendForInline();
    const second = service.suspendForInline();
    service.setVisible(false);
    expect(player.pauseVideo).toHaveBeenCalledTimes(1);
    expect(service.embed()?.generation).toBe(generation);
    expect(service.queue.order().length).toBe(1);
    first();
    expect(service.competingPlayer()).toBe(1);
    service.play();
    expect(player.playVideo).not.toHaveBeenCalled();
    second();
    service.setVisible(true);
    expect(player.playVideo).not.toHaveBeenCalled();
  });

  it('ignores old callbacks and clears on account change or managed disconnect', async () => {
    gate.check.and.resolveTo(true);
    await service.request(video);
    const old = service.embed()!.generation;
    session.set({userName: 'other'});
    service.attach(old, player);
    expect(service.ready()).toBeFalse();
    TestBed.tick();
    expect(service.video()).toBeNull();
    await service.request(video);
    connection.set({kind:'ready', status:{enabled:true, linked:true, connected:false}});
    TestBed.tick();
    expect(service.video()).toBeNull();
  });

  it('reuses the player for duplicate occurrences and accepts one genuine end per occurrence', async () => {
    gate.check.and.resolveTo(true);
    const queue = service.queue;
    const collection = new ManagedCollection<ManagedPlaylistItem>(item => item.playlistItemId);
    collection.apply({items: [
      {playlistItemId:'second', videoId:video.id, position:1, title:'Second', thumbnails:{}},
      {playlistItemId:'first', videoId:video.id, position:0, title:'First', thumbnails:{}}
    ] as ManagedPlaylistItem[], nextPageToken:null, totalCount:2, hasMore:false, isComplete:true}, '');
    service.startPlaylist({playlistId:'PL-test', title:'Test'} as ManagedPlaylist, collection, false);
    await Promise.resolve();
    const generation = service.embed()!.generation;
    service.setVisible(true);
    service.attach(generation, player);
    service.stateChanged(generation, 1);
    player.getPlayerState.and.returnValue(0);
    player.getCurrentTime.and.returnValue(125);
    service.stateChanged(generation, 0);
    expect(queue.current()).toBe('second');
    expect(player.cueVideoById).toHaveBeenCalledOnceWith(video.id, 0);
    service.stateChanged(generation, 0);
    expect(player.cueVideoById).toHaveBeenCalledTimes(1);
    service.stateChanged(generation, 5);
    service.stateChanged(generation, 1);
    player.getCurrentTime.and.returnValue(1);
    service.stateChanged(generation, 0);
    expect(queue.status()).toBe('');
    player.getCurrentTime.and.returnValue(125);
    service.stateChanged(generation, 0);
    expect(queue.status()).toBe('Queue finished.');
    expect(gate.check).toHaveBeenCalledTimes(1);
    service.close();
  });

  it('waits for explicit continuation when an ended occurrence is hidden', async () => {
    gate.check.and.resolveTo(true);
    await service.request(video);
    const generation = service.embed()!.generation;
    service.attach(generation, player);
    service.queue.repeat.set('One');
    service.setVisible(true);
    service.stateChanged(generation, 1);
    service.setVisible(false);
    player.getPlayerState.and.returnValue(0);
    player.getCurrentTime.and.returnValue(125);
    service.stateChanged(generation, 0);
    expect(service.waitingForVisibility()).toBeTrue();
    expect(player.cueVideoById).not.toHaveBeenCalled();
    service.setVisible(true);
    expect(player.cueVideoById).not.toHaveBeenCalled();
    service.continueQueue();
    expect(player.cueVideoById).toHaveBeenCalledOnceWith(video.id, 0);
    service.close();
  });

  it('classifies client identification errors and clamps stored panel sizes', () => {
    expect(playerError(153)).toContain('referrer');
    expect(savedPlaybackWidth('invalid')).toBe(512);
    expect(savedPlaybackWidth('800')).toBe(720);
    expect(playbackWidth(720, 445)).toBe(445);
  });
});

describe('YouTube API loader', () => {
  it('shares an in-flight script and reports a load error', async () => {
    const loader = TestBed.inject(YouTubePlayerApiLoader);
    const first = loader.load();
    const again = loader.load();
    expect(again).toBe(first);
    const scripts = document.querySelectorAll('script[src="https://www.youtube.com/iframe_api"]');
    expect(scripts.length).toBe(1);
    scripts[0].dispatchEvent(new Event('error'));
    await expectAsync(first).toBeRejected();
    expect(document.querySelector('script[src="https://www.youtube.com/iframe_api"]')).toBeNull();
  });
});
