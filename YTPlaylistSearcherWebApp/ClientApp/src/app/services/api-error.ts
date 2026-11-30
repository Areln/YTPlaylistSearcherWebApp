import { HttpErrorResponse } from '@angular/common/http';

export function apiError(error: unknown, fallback = 'Could not complete the request. Try again.'):
  { code?: string; message: string } {
  if (!(error instanceof HttpErrorResponse)) return { message: fallback };
  if (error.status === 0) return { code: 'network_error', message: 'Could not reach the app. Check your connection and try again.' };

  const problem = error.error;
  if (typeof problem?.code === 'string' && typeof problem.title === 'string') {
    const reference = typeof problem.reference === 'string' ? ` Reference ${problem.reference}.` : '';
    return { code: problem.code, message: problem.title + reference };
  }

  if (error.status === 401) return { code: 'authentication_required', message: 'Sign in again to continue.' };
  if (error.status === 403) return { code: 'permission_denied', message: 'You do not have permission to perform this action.' };
  if (error.status === 429) return { code: 'rate_limited', message: 'Too many requests. Try again later.' };
  return { message: fallback };
}
