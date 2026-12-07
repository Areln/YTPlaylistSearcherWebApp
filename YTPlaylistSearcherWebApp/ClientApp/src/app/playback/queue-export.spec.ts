import { HttpErrorResponse } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthGuard, BrowserSession } from '../AuthGuard';
import { ConnectionState, ConnectionStateService } from '../services/connection-state.service';
import { YouTubeService } from '../services/youtube.service';
import { PlaybackQueueService, QueueEntry } from './playback-queue.service';
import { captureQueue, QueueExportService, selectExport } from './queue-export.service';

describe('Save queue as playlist', () => {
  const first = 'abcdefghijk';
  const second = 'zyxwvutsrqp';
  const metadata = {title: 'Example', description: '', privacyStatus: 'private' as const};
  const playlist = {playlistId: 'PLExample', title: 'Example'};
  let service: QueueExportService;
  let queue: PlaybackQueueService;
  let session: ReturnType<typeof signal<BrowserSession | null>>;
  let connection: ReturnType<typeof signal<ConnectionState>>;
  let youtube: jasmine.SpyObj<YouTubeService>;

  beforeEach(() => {
    session = signal<BrowserSession | null>({userName: 'sample'});
    connection = signal<ConnectionState>({kind:'ready',status:{connected:true, enabled:true, linked:true}});
    youtube = jasmine.createSpyObj('YouTubeService', ['createQueueExport', 'addQueueExportItem', 'playlists'],
      {queueExportRevision: signal(0)});
    youtube.createQueueExport.and.resolveTo(playlist as Awaited<ReturnType<YouTubeService['createQueueExport']>>);
    youtube.addQueueExportItem.and.resolveTo();
    TestBed.configureTestingModule({providers: [
      {provide: AuthGuard, useValue: {session}},
      {provide: ConnectionStateService, useValue: {state:connection}},
      {provide: YouTubeService, useValue:youtube}
    ]});
    service = TestBed.inject(QueueExportService);
    queue = TestBed.inject(PlaybackQueueService);
  });

  it('freezes the three scopes, allows repeated IDs and excludes entries with no usable ID', () => {
    const entries: QueueEntry[] = [
      {key:'1', id:first, title:'First'}, {key:'2', id:second, title:'Current'},
      {key:'3', id:first, title:'Duplicate'}, {key:'4', id:null, title:'Missing'},
      {key:'5', id:'invalid', title:'Invalid'}
    ];
    queue.snapshot(entries, false, true);
    queue.select('2');
    queue.fail('3');
    const snapshot = captureQueue(queue);
    queue.select('3');
    queue.clearUpcoming();
    expect(snapshot.partial).toBeTrue();
    expect(selectExport(snapshot, 'entire', true)).toEqual({ids:[first,second,first], excluded:2, duplicatesOmitted:0});
    expect(selectExport(snapshot, 'current', true).ids).toEqual([second,first]);
    expect(selectExport(snapshot, 'upcoming', true).ids).toEqual([first]);
    expect(selectExport(snapshot, 'entire', false).ids).toEqual([first,second]);
  });

  it('preserves the effective order, duplicate positions and the source queue', async () => {
    queue.snapshot([queue.createEntry({id:first,title:'First'}), queue.createEntry({id:second,title:'Second'})], true, false);
    const before = queue.order();
    const ids = before.map(entry => entry.id!);
    ids.push(ids[0]);
    expect(await service.start(metadata, ids, () => {})).toBeTrue();
    expect(youtube.addQueueExportItem.calls.allArgs()).toEqual(ids.map((id, index) => ['PLExample', index, id]));
    expect(queue.order()).toBe(before);
    expect(service.progress()).toEqual(jasmine.objectContaining({phase:'complete', inserted:3}));
    expect(youtube.queueExportRevision()).toBeGreaterThan(0);
  });

  it('stops on an uncertain insertion and keeps the confirmed playlist without retrying', async () => {
    youtube.addQueueExportItem.and.returnValues(Promise.resolve(), Promise.reject(new HttpErrorResponse({
      status:502, error:{code:'youtube_write_uncertain', title:'Unknown outcome'}
    })));
    await service.start(metadata, [first,first,second], () => {});
    expect(service.progress()).toEqual(jasmine.objectContaining({phase:'partial', playlist, inserted:1, uncertain:1, failed:0}));
    expect(youtube.addQueueExportItem).toHaveBeenCalledTimes(2);
    expect(youtube.createQueueExport).toHaveBeenCalledTimes(1);
  });

  it('stops at quota failure and reports the attempted entry separately', async () => {
    youtube.addQueueExportItem.and.rejectWith(new HttpErrorResponse({
      status:503, error:{code:'youtube_quota_exceeded', title:'Quota reached'}
    }));
    await service.start(metadata, [first,second], () => {});
    expect(service.progress()).toEqual(jasmine.objectContaining({phase:'partial', inserted:0, failed:1, uncertain:0}));
    expect(youtube.addQueueExportItem).toHaveBeenCalledTimes(1);
  });

  it('lets the in-flight insertion finish after cancellation and ignores duplicate submissions', async () => {
    let finish!: () => void;
    const pending = new Promise<void>(resolve => finish = resolve);
    youtube.addQueueExportItem.and.returnValue(pending);
    const job = service.start(metadata, [first,second], () => {});
    await Promise.resolve();
    expect(await service.start(metadata, [second], () => {})).toBeFalse();
    service.cancel();
    finish();
    await job;
    expect(service.progress()).toEqual(jasmine.objectContaining({phase:'cancelled', inserted:1}));
    expect(youtube.addQueueExportItem).toHaveBeenCalledTimes(1);
  });

  it('ignores late results from a prior account', async () => {
    const job = service.start(metadata, [first,second], () => {});
    session.set({userName:'other'});
    await job;
    expect(service.progress()).toBeUndefined();
    expect(youtube.addQueueExportItem).not.toHaveBeenCalled();
  });

  it('requires a connection and a valid bounded selection', async () => {
    expect(await service.start(metadata, [], () => {})).toBeFalse();
    expect(await service.start(metadata, Array(31).fill(first), () => {})).toBeFalse();
    connection.set({kind:'ready',status:{connected:false, enabled:true, linked:true}});
    expect(await service.start(metadata, [first], () => {})).toBeFalse();
    expect(youtube.createQueueExport).not.toHaveBeenCalled();
  });

  it('blocks a second creation after an uncertain response until the user checks the playlist list', async () => {
    youtube.createQueueExport.and.rejectWith(new HttpErrorResponse({
      status:502, error:{code:'youtube_write_confirmed', title:'Created but unreadable'}
    }));
    await service.start(metadata, [first], () => {});
    expect(service.progress()).toEqual(jasmine.objectContaining({phase:'failed', creationUncertain:true}));
    expect(await service.start(metadata, [first], () => {})).toBeFalse();
    expect(youtube.createQueueExport).toHaveBeenCalledTimes(1);
    expect(youtube.addQueueExportItem).not.toHaveBeenCalled();
    service.dismiss();
    expect(service.progress()?.creationUncertain).toBeTrue();
    await service.verifyCreation();
    expect(youtube.playlists).toHaveBeenCalledTimes(1);
    service.dismiss();
    expect(service.progress()).toBeUndefined();
  });
});

