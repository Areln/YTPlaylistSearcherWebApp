import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';

export interface YouTubeConnection { enabled: boolean; linked: boolean; connected: boolean; }
export type Privacy = 'private' | 'unlisted' | 'public';
export interface PlaylistEdit { title: string; description: string; privacyStatus: Privacy; }
export interface YouTubePlaylist {
  id: string;
  snippet: { title: string; description: string; thumbnails?: { medium?: { url: string }; default?: { url: string } } };
  status: { privacyStatus: Privacy };
}
export interface YouTubeItem { id: string; snippet: { title: string }; }
export interface YouTubePage<T> { items: T[]; nextPageToken?: string; }

@Injectable({ providedIn: 'root' })
export class YouTubeService {
  constructor(private http: HttpClient, @Inject('BASE_URL') private baseUrl: string) {}

  available() {
    return firstValueFrom(this.http.get<{ enabled: boolean }>(this.baseUrl + 'google/available'));
  }

  status() {
    return firstValueFrom(this.http.get<YouTubeConnection>(this.baseUrl + 'youtube/status'));
  }

  async authorize(action: 'signin' | 'link' | 'youtube') {
    const result = await firstValueFrom(this.http.post<{ url: string }>(this.baseUrl + 'google/' + action, {}));
    const url = new URL(result.url);
    if (url.origin !== 'https://accounts.google.com' || url.pathname !== '/o/oauth2/v2/auth') {
      throw new Error('Unexpected Google authorization URL.');
    }
    window.location.assign(url.href);
  }

  playlists(pageToken = '') {
    return this.page<YouTubePlaylist>('playlists', pageToken);
  }

  items(id: string, pageToken = '') {
    return this.page<YouTubeItem>(this.playlistPath(id) + '/items', pageToken);
  }

  save(input: PlaylistEdit, id?: string) {
    const root = this.baseUrl + 'youtube/';
    return firstValueFrom(id
      ? this.http.put<YouTubePlaylist>(root + this.playlistPath(id), input)
      : this.http.post<YouTubePlaylist>(root + 'playlists', input));
  }

  add(id: string, videoId: string) {
    return firstValueFrom(this.http.post(this.baseUrl + 'youtube/' + this.playlistPath(id) + '/items', { videoId }));
  }

  remove(id: string, itemId: string) {
    return firstValueFrom(this.http.delete(this.baseUrl + 'youtube/' + this.playlistPath(id) + '/items/' + encodeURIComponent(itemId)));
  }

  disconnect() {
    return firstValueFrom(this.http.post(this.baseUrl + 'youtube/disconnect', {}));
  }

  message(error: unknown): string {
    if (!(error instanceof HttpErrorResponse) || typeof error.error?.message !== 'string') {
      return 'Could not complete the request. Try again.';
    }
    const { message, reference } = error.error;
    return typeof reference === 'string' ? `${message} Reference ${reference}.` : message;
  }

  private playlistPath(id: string) {
    return 'playlists/' + encodeURIComponent(id);
  }

  private page<T>(path: string, pageToken: string) {
    const params = pageToken ? new HttpParams().set('pageToken', pageToken) : undefined;
    return firstValueFrom(this.http.get<YouTubePage<T>>(this.baseUrl + 'youtube/' + path, { params }));
  }
}
