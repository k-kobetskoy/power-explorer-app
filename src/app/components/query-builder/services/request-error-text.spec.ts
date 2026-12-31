import { HttpErrorResponse } from '@angular/common/http';
import { requestErrorText } from './request-error-text';

describe('requestErrorText', () => {
  const url = 'https://org.crm.dynamics.com/api/data/v9.2/EntityDefinitions';

  it('gives the answer of the server', () => {
    const error = new HttpErrorResponse({ url, status: 429, error: { error: { message: 'The server is busy.' } } });

    expect(requestErrorText(error)).toBe('The server is busy.');
  });

  it('gives the HTTP status, without the address, when the answer says nothing', () => {
    const error = new HttpErrorResponse({ url, status: 503, statusText: 'Service Unavailable', error: 'boom' });

    expect(requestErrorText(error)).toBe('The request failed with HTTP 503.');
  });

  it('says that the server did not answer', () => {
    const error = new HttpErrorResponse({ url, status: 0, statusText: 'Unknown Error' });

    expect(requestErrorText(error)).toBe('The server did not answer.');
  });

  it('gives the message of another error', () => {
    expect(requestErrorText(new Error('Could not get an access token'))).toBe('Could not get an access token');
  });
});
