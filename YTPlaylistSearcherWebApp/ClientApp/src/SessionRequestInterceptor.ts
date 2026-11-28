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
    return next.handle(outgoing).pipe(catchError((error: HttpErrorResponse) => {
      const path = url.pathname.toLowerCase();
      if (error.status === 401 && (path.startsWith('/playlist/') || path.startsWith('/youtube/') ||
          path === '/google/link' || path === '/google/youtube')) {
        this.injector.get(AuthGuard).expireSession();
      }

      return throwError(() => error);
    }));
  }
}
