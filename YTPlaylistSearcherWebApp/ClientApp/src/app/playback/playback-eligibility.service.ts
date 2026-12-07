import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';

export function validVideoId(id: string | null | undefined): id is string {
  return typeof id === 'string' && id.length === 11 && /^[A-Za-z0-9_-]+$/.test(id);
}

@Injectable({providedIn: 'root'})
export class PlaybackEligibilityService {
  constructor(private readonly http: HttpClient, @Inject('BASE_URL') private readonly baseUrl: string) {}

  async check(id: string) {
    if (!validVideoId(id)) return false;
    const url = this.baseUrl + 'playback/eligibility/' + id;
    try {
      const result = await firstValueFrom(this.http.get<{eligible: boolean}>(url));
      if (typeof result?.eligible !== 'boolean') throw this.unavailable(200, 'The server returned an invalid playback eligibility response.');
      return result.eligible;
    } catch (error) {
      if (error instanceof HttpErrorResponse && (error.status === 404 || (error.status === 200 && !error.error?.code))) {
        throw this.unavailable(error.status, 'The playback eligibility endpoint is unavailable. Check that the app backend is up to date.');
      }
      throw error;
    }
  }

  private unavailable(status: number, title: string) {
    return new HttpErrorResponse({status, error: {code: 'playback_endpoint_unavailable', title}});
  }
}
