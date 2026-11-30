import { HttpErrorResponse } from '@angular/common/http';
import { apiError } from './api-error';

describe('API problem responses', () => {
  it('keeps an invalid YouTube grant separate from an expired app session', () => {
    const grant = new HttpErrorResponse({ status: 409, error: {
      code: 'youtube_grant_invalid', title: 'Reconnect YouTube.', reference: 'test-ref'
    } });
    expect(apiError(grant)).toEqual({ code: 'youtube_grant_invalid', message: 'Reconnect YouTube. Reference test-ref.' });
    expect(apiError(new HttpErrorResponse({ status: 401 })).code).toBe('authentication_required');
  });

  it('uses safe fallback text for an unstructured error body', () => {
    const response = new HttpErrorResponse({ status: 500, error: { message: 'Internal SQL details' } });
    expect(apiError(response).message).not.toContain('SQL');
    expect(apiError(new HttpErrorResponse({ status: 0 })).code).toBe('network_error');
  });
});
