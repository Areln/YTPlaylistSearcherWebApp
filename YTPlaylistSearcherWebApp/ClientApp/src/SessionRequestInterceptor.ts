import { PlaybackService } from './app/playback/playback.service';
import { HttpErrorResponse, HttpEvent, HttpHandler, HttpInterceptor, HttpRequest } from '@angular/common/http';
import { Inject, Injectable, Injector } from '@angular/core';
import { Observable, catchError, throwError } from 'rxjs';
import { AuthGuard } from './app/AuthGuard';

@Injectable()
export class SessionRequestInterceptor implements HttpInterceptor {
  constructor(private injector: Injector, @Inject('BASE_URL') private baseUrl: string) {}

  intercept(request: HttpRequest<unknown>, next: HttpHandler): Observable<HttpEvent<unknown>> {
    const url = new URL(request.url, this.baseUrl);
    if (url.origin !== new URL(this.baseUrl).origin) return next.handle(request);

    const safe = request.method === 'GET' || request.method === 'HEAD';
    const outgoing = safe ? request : request.clone({ setHeaders: { 'X-YTPS-Request': '1' } });
    const path = url.pathname.toLowerCase();
    const protectedRequest = path.startsWith('/playlist/') || path.startsWith('/youtube/') || path.startsWith('/playback/') ||
      path === '/google/link' || path === '/google/youtube';
    const auth = protectedRequest ? this.injector.get(AuthGuard) : undefined;
    const session = auth?.session();
    return next.handle(outgoing).pipe(catchError((error: HttpErrorResponse) => {
      if (error.status === 401 && auth && auth.session() === session) auth.expireSession();
      if (path.startsWith('/youtube/') && session && auth?.session() === session &&
          ['youtube_grant_invalid', 'youtube_connection_required', 'youtube_channel_not_found'].includes(error.error?.code)) {
        const playback = this.injector.get(PlaybackService);
        if (playback.video()?.managed || playback.queue.hasPrivateEntries()) playback.close();
      }
      return throwError(() => error);
    }));
  }
}
