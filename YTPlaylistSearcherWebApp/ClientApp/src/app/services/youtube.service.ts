import { ManagedPage, ManagedPlaylist, ManagedPlaylistItem, Privacy } from './managed-playlist';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Inject, Injectable, signal } from '@angular/core';
import { firstValueFrom, fromEvent, takeUntil } from 'rxjs';

export interface YouTubeConnection { enabled: boolean; linked: boolean; connected: boolean; }
export interface PlaylistEdit { title: string; description: string; privacyStatus: Privacy; }

@Injectable({ providedIn: 'root' })
export class YouTubeService {
  readonly queueExportRevision = signal(0);
  constructor(private http: HttpClient, @Inject('BASE_URL') private baseUrl: string) {}

  available() {
    return firstValueFrom(this.http.get<{ enabled: boolean }>(this.baseUrl + 'google/available'));
  }

  status() {
    return firstValueFrom(this.http.get<YouTubeConnection>(this.baseUrl + 'youtube/status'));
  }

  async authorize(action: 'signin' | 'link' | 'youtube', from?: 'settings' | 'playlists', stillCurrent = () => true) {
    const result = await firstValueFrom(this.http.post<{ url: string }>(this.baseUrl + 'google/' + action, {}, { params: from ? { from } : undefined }));
    const url = new URL(result.url);
    if (url.origin !== 'https://accounts.google.com' || url.pathname !== '/o/oauth2/v2/auth') {
      throw new Error('Unexpected Google authorization URL.');
    }
    if (stillCurrent()) window.location.assign(url.href);
  }

  playlists(pageToken = '', signal?: AbortSignal) {
    return this.page<ManagedPlaylist>('playlists', pageToken, signal);
  }

  playlist(id: string) {
    return firstValueFrom(this.http.get<ManagedPlaylist>(this.baseUrl + 'youtube/' + this.playlistPath(id)));
  }

  items(id: string, pageToken = '', signal?: AbortSignal) {
    return this.page<ManagedPlaylistItem>(this.playlistPath(id) + '/items', pageToken, signal);
  }

  save(input: PlaylistEdit, id?: string) {
    const root = this.baseUrl + 'youtube/';
    return firstValueFrom(id
      ? this.http.put<ManagedPlaylist>(root + this.playlistPath(id), input)
      : this.http.post<ManagedPlaylist>(root + 'playlists', input));
  }

  add(id: string, videoId: string) {
    return firstValueFrom(this.http.post(this.baseUrl + 'youtube/' + this.playlistPath(id) + '/items', { videoId }));
  }

  createQueueExport(input: PlaylistEdit) {
    return firstValueFrom(this.http.post<ManagedPlaylist>(this.baseUrl + 'youtube/queue-exports', input));
  }

  addQueueExportItem(id: string, position: number, videoId: string) {
    return firstValueFrom(this.http.post<void>(this.baseUrl + 'youtube/queue-exports/' +
      encodeURIComponent(id) + '/items/' + position, {videoId}));
  }

  remove(id: string, itemId: string) {
    return firstValueFrom(this.http.delete(this.baseUrl + 'youtube/' + this.playlistPath(id) + '/items/' + encodeURIComponent(itemId)));
  }

  deletePlaylist(id: string) {
    return firstValueFrom(this.http.delete<void>(this.baseUrl + 'youtube/' + this.playlistPath(id)));
  }

  disconnect() {
    return firstValueFrom(this.http.post(this.baseUrl + 'youtube/disconnect', {}));
  }

  private playlistPath(id: string) {
    return 'playlists/' + encodeURIComponent(id);
  }

  private page<T>(path: string, pageToken: string, signal?: AbortSignal) {
    const params = pageToken ? new HttpParams().set('pageToken', pageToken) : undefined;
    if (signal?.aborted) return Promise.reject(new DOMException('Playlist read cancelled.', 'AbortError'));
    const request = this.http.get<ManagedPage<T>>(this.baseUrl + 'youtube/' + path, { params });
    return firstValueFrom(signal ? request.pipe(takeUntil(fromEvent(signal, 'abort'))) : request);
  }
}
