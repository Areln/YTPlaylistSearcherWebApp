import { ManagedPage, ManagedPlaylist, ManagedPlaylistItem, Privacy } from './managed-playlist';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';

export interface YouTubeConnection { enabled: boolean; linked: boolean; connected: boolean; }
export interface PlaylistEdit { title: string; description: string; privacyStatus: Privacy; }

@Injectable({ providedIn: 'root' })
export class YouTubeService {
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

  playlists(pageToken = '') {
    return this.page<ManagedPlaylist>('playlists', pageToken);
  }

  playlist(id: string) {
    return firstValueFrom(this.http.get<ManagedPlaylist>(this.baseUrl + 'youtube/' + this.playlistPath(id)));
  }

  items(id: string, pageToken = '') {
    return this.page<ManagedPlaylistItem>(this.playlistPath(id) + '/items', pageToken);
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

  private page<T>(path: string, pageToken: string) {
    const params = pageToken ? new HttpParams().set('pageToken', pageToken) : undefined;
    return firstValueFrom(this.http.get<ManagedPage<T>>(this.baseUrl + 'youtube/' + path, { params }));
  }
}
