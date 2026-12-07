import { TestBed } from '@angular/core/testing';
import { ManagedCollection, ManagedPage, ManagedPlaylist, ManagedPlaylistItem } from '../services/managed-playlist';
import { YouTubeService } from '../services/youtube.service';
import { PlaybackQueueService, QUEUE_RANDOM } from './playback-queue.service';

const playlist = {playlistId:'PL-test', title:'Example'} as ManagedPlaylist;
function item(id: string, position: number, videoId: string | null = 'abcdefghijk') {
  return {playlistItemId: id, position, videoId, title: id, thumbnails: {}} as ManagedPlaylistItem;
}
function page(items: ManagedPlaylistItem[], token: string | null): ManagedPage<ManagedPlaylistItem> {
  return {items, nextPageToken:token, hasMore:!!token, isComplete:!token, totalCount:null};
}

describe('Playlist playback queue', () => {
  let queue: PlaybackQueueService;
  let youtube: jasmine.SpyObj<YouTubeService>;
  let items: ManagedCollection<ManagedPlaylistItem>;

  beforeEach(() => {
    youtube = jasmine.createSpyObj('YouTubeService', ['items']);
    TestBed.configureTestingModule({providers: [
      {provide: YouTubeService, useValue: youtube}, {provide: QUEUE_RANDOM, useValue: () => 0}
    ]});
    queue = TestBed.inject(PlaybackQueueService);
    items = new ManagedCollection(item => item.playlistItemId);
  });

  it('reuses the bookmark, merges overlapping occurrences, and delays shuffle until the queue is complete', async () => {
    items.apply(page([item('B',1), item('A',0)], 'more'), '');
    queue.open(playlist, items.fork(), true);
    expect(queue.shufflePending()).toBeTrue();
    expect(queue.order().map(row => row.key)).toEqual(['A','B']);
    youtube.items.and.resolveTo(page([item('B',1), item('C',2,null)], null));
    await queue.retrieve(() => {}, fail);
    expect(youtube.items.calls.mostRecent().args.slice(0,2)).toEqual(['PL-test','more']);
    expect(queue.phase()).toBe('complete');
    expect(queue.shuffled()).toBeTrue();
    expect(queue.order().map(row => row.key)).toEqual(['B','C','A']);
    expect(queue.order().filter(row => row.id === 'abcdefghijk').length).toBe(2);
    expect(items.items.length).toBe(2);
  });

  it('preserves current and visited entries when restoring order', () => {
    items.apply(page([item('A',0),item('B',1),item('C',2),item('D',3)], null), '');
    queue.open(playlist, items, false);
    queue.select('A');
    queue.select('B');
    queue.applyShuffle(true);
    expect(queue.order().map(entry => entry.key)).toEqual(['A','B','D','C']);
    queue.select('D');
    queue.applyShuffle(false);
    expect(queue.current()).toBe('D');
    expect(queue.order().map(entry => entry.key)).toEqual(['A','B','D','C']);
    expect(queue.candidate(-1)?.key).toBe('B');
  });

  it('does not wrap partial queues and ignores a response after cancellation', async () => {
    items.apply(page([item('A',0)], 'more'), '');
    queue.open(playlist, items, false);
    queue.select('A');
    let resolve!: (page: ManagedPage<ManagedPlaylistItem>) => void;
    youtube.items.and.returnValue(new Promise(done => resolve = done));
    const pending = queue.retrieve(() => {}, fail);
    queue.cancel();
    expect(youtube.items.calls.mostRecent().args[2]?.aborted).toBeTrue();
    resolve(page([item('B',1)], null));
    await pending;
    expect(queue.phase()).toBe('cancelled');
    expect(queue.candidate(1, true)).toBeUndefined();
    expect(queue.order().map(row => row.key)).toEqual(['A']);
  });

  it('keeps repeated play-next entries ahead of new source pages and appends at the tail', async () => {
    items.apply(page([item('A',0)], 'more'), '');
    queue.open(playlist, items, false);
    queue.select('A');
    const next = queue.createEntry({id:'abcdefghijk', title:'Next'});
    const recent = queue.createEntry({id:'abcdefghijk', title:'Recent'});
    const tail = queue.createEntry({id:'abcdefghijk', title:'Tail'});
    queue.insert(next, true);
    queue.insert(recent, true);
    queue.insert(tail, false);
    youtube.items.and.resolveTo(page([item('B',1)], null));
    await queue.retrieve(() => {}, fail);
    expect(queue.order().map(row => row.key)).toEqual(['A',recent.key,next.key,'B',tail.key]);
    queue.applyShuffle(true);
    expect(queue.order()[1].key).toBe(recent.key);
    queue.removeUpcoming(next.key);
    queue.move(tail.key, 1);
    queue.applyShuffle(false);
    expect(queue.order()[1].key).toBe(tail.key);
    expect(queue.order().some(row => row.key === next.key)).toBeFalse();
    expect(queue.current()).toBe('A');
  });

  it('cancels pending pages when clearing upcoming and keeps the current occurrence', async () => {
    items.apply(page([item('A',0), item('B',1)], 'more'), '');
    queue.open(playlist, items, false);
    queue.select('A');
    let resolve!: (page: ManagedPage<ManagedPlaylistItem>) => void;
    youtube.items.and.returnValue(new Promise(done => resolve = done));
    const pending = queue.retrieve(() => {}, fail);
    queue.clearUpcoming();
    resolve(page([item('C',2)], null));
    await pending;
    expect(queue.current()).toBe('A');
    expect(queue.order().map(row => row.key)).toEqual(['A']);
    expect(queue.phase()).toBe('complete');
    expect(youtube.items.calls.mostRecent().args[2]?.aborted).toBeTrue();
  });
});
