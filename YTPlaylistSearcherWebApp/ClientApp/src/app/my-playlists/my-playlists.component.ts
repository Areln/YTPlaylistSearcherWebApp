import { ChangeDetectionStrategy, Component, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { PlaylistEdit, YouTubeConnection, YouTubeItem, YouTubePlaylist, YouTubeService } from '../services/youtube.service';

@Component({
  standalone: false,
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-my-playlists',
  templateUrl: './my-playlists.component.html',
  styleUrls: ['./my-playlists.component.css']
})
export class MyPlaylistsComponent implements OnInit {
  connection?: YouTubeConnection;
  playlists: YouTubePlaylist[] = [];
  items: YouTubeItem[] = [];
  playlistPage?: string;
  itemPage?: string;
  selected?: YouTubePlaylist;
  draft?: PlaylistEdit;
  videoInput = '';
  busy = false;
  error = '';
  notice = '';

  constructor(private youtube: YouTubeService, private route: ActivatedRoute) {}

  ngOnInit() {
    const status = this.route.snapshot.queryParamMap.get('google');
    if (status === 'connected') this.notice = 'YouTube permission saved.';
    else if (status === 'linked') this.notice = 'Google sign-in linked to your app account.';
    else if (status === 'permission-required') this.notice = 'Playlist permission was not granted. Connect YouTube to try again.';
    else if (status === 'already-linked') this.notice = 'This Google account could not be linked. A Google account can only be linked to one app account.';
    else if (status === 'session-expired') this.notice = 'Your session expired during authorization. Sign in and try again.';
    else if (status) this.notice = 'Google authorization did not finish. Try again.';

    void this.run(async () => {
      this.connection = await this.youtube.status();
      if (this.connection.connected) await this.loadPlaylists();
    });
  }

  connect(action: 'link' | 'youtube') {
    return this.run(() => this.youtube.authorize(action));
  }

  disconnect() {
    return this.run(async () => {
      await this.youtube.disconnect();
      this.connection = { ...this.connection!, connected: false };
      this.playlists = [];
      this.cancelEdit();
      this.notice = 'YouTube disconnected from this app.';
    });
  }

  morePlaylists() {
    return this.run(() => this.loadPlaylists(this.playlistPage));
  }

  reloadPlaylists() {
    return this.run(() => this.loadPlaylists());
  }

  private async loadPlaylists(page = '') {
    const result = await this.youtube.playlists(page);
    this.playlists = page ? [...this.playlists, ...result.items] : result.items;
    this.playlistPage = result.nextPageToken;
  }

  create() {
    this.cancelEdit();
    this.draft = { title: '', description: '', privacyStatus: 'private' };
  }

  edit(playlist: YouTubePlaylist) {
    this.selected = playlist;
    this.draft = {
      title: playlist.snippet.title,
      description: playlist.snippet.description,
      privacyStatus: playlist.status.privacyStatus
    };
    this.items = [];
    this.itemPage = undefined;
    this.videoInput = '';
    return this.run(() => this.loadItems(playlist.id));
  }

  cancelEdit() {
    this.selected = undefined;
    this.draft = undefined;
    this.items = [];
    this.itemPage = undefined;
    this.videoInput = '';
  }

  save() {
    const draft = this.draft;
    const selected = this.selected;
    if (!draft?.title.trim()) return;
    return this.run(async () => {
      const playlist = await this.youtube.save(draft, selected?.id);
      this.playlists = selected ? this.playlists.map(item => item.id === playlist.id ? playlist : item) :
        [playlist, ...this.playlists];
      this.selected = playlist;
      this.notice = selected ? 'Playlist saved.' : 'Playlist created.';
    });
  }

  moreItems() {
    const playlist = this.selected;
    if (!playlist) return;
    return this.run(() => this.loadItems(playlist.id, this.itemPage));
  }

  addVideo() {
    const playlist = this.selected;
    if (!playlist) return;
    const input = this.videoInput.trim();
    let videoId = input;
    if (!/^[\w-]{11}$/.test(input)) {
      try {
        const url = new URL(input);
        videoId = url.hostname === 'youtu.be' ? url.pathname.slice(1) :
          ['www.youtube.com', 'youtube.com', 'm.youtube.com'].includes(url.hostname)
            ? url.searchParams.get('v') ?? url.pathname.match(/^\/(?:shorts|live|embed)\/([\w-]{11})$/)?.[1] ?? '' : '';
      } catch { videoId = ''; }
    }
    if (!/^[\w-]{11}$/.test(videoId)) {
      this.error = 'Enter a YouTube video URL or an 11-character video ID.';
      return;
    }

    return this.run(async () => {
      await this.youtube.add(playlist.id, videoId);
      this.videoInput = '';
      this.notice = 'Video added.';
      await this.loadItems(playlist.id);
    });
  }

  remove(item: YouTubeItem) {
    const playlist = this.selected;
    if (!playlist || !window.confirm('Remove this video from the playlist?')) return;
    return this.run(async () => {
      await this.youtube.remove(playlist.id, item.id);
      this.items = this.items.filter(video => video.id !== item.id);
      this.notice = 'Video removed.';
      await this.loadItems(playlist.id);
    });
  }

  private async loadItems(id: string, page = '') {
    const result = await this.youtube.items(id, page);
    this.items = page ? [...this.items, ...result.items] : result.items;
    this.itemPage = result.nextPageToken;
  }

  private async run(action: () => Promise<void>) {
    if (this.busy) return;
    this.busy = true;
    this.error = '';
    try { await action(); }
    catch (error) { this.error = this.youtube.message(error); }
    finally { this.busy = false; }
  }
}
