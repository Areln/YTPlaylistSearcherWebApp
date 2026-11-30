import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Inject, Injectable, signal } from '@angular/core';
import { CanActivate, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';

export interface BrowserSession {
  userName: string;
}

@Injectable({ providedIn: 'root' })
export class AuthGuard implements CanActivate {
  private readonly currentSession = signal<BrowserSession | null>(null);
  readonly session = this.currentSession.asReadonly();

  constructor(private router: Router, private http: HttpClient, @Inject('BASE_URL') private baseUrl: string) {
    localStorage.removeItem('jwt');
    localStorage.removeItem('refreshToken');
  }

  onLogin(response: BrowserSession) {
    this.currentSession.set(response);
  }

  async canActivate() {
    try {
      const session = await firstValueFrom(this.http.get<BrowserSession>(this.baseUrl + 'login/session'));
      if (this.currentSession()?.userName !== session.userName) this.onLogin(session);
      return true;
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 401) this.currentSession.set(null);
      return this.router.createUrlTree(['/loggedout']);
    }
  }

  async signOut(): Promise<boolean> {
    try {
      await firstValueFrom(this.http.post(this.baseUrl + 'login/logout', {}));
      this.currentSession.set(null);
      return true;
    } catch {
      return false;
    }
  }

  expireSession() {
    this.currentSession.set(null);
    void this.router.navigate(['/loggedout'], { queryParams: { reason: 'session-expired' } });
  }
}
