import { MAX_LOG_BYTES, describeError, formatLogLine, shouldRotate } from '../../../shared/log-format';

describe('log-format', () => {
  describe('formatLogLine', () => {
    const date = new Date('2026-01-02T03:04:05.000Z');

    it('writes time, level, tag, message and detail on one line', () => {
      expect(formatLogLine(date, 'WARN', 'IPC', 'Rejected', 'name=Error'))
        .toBe('2026-01-02T03:04:05.000Z WARN [IPC] Rejected name=Error\n');
    });

    it('omits an empty detail', () => {
      expect(formatLogLine(date, 'INFO', 'MAIN', 'Started')).toBe('2026-01-02T03:04:05.000Z INFO [MAIN] Started\n');
    });

    it('keeps an entry on one line', () => {
      const line = formatLogLine(date, 'ERROR', 'MSAL', 'first\nsecond\r\nthird');
      expect(line.trimEnd().includes('\n')).toBe(false);
      expect(line).toContain('first second third');
    });
  });

  describe('describeError', () => {
    it('returns the name and the codes, never the message or the stack', () => {
      const error = Object.assign(new Error('user@example.com in tenant 1234'), {
        name: 'ServerError', errorCode: 'invalid_grant', subError: 'bad_token', code: 'ECONNRESET',
      });
      const text = describeError(error);
      expect(text).toBe('name=ServerError code=ECONNRESET errorCode=invalid_grant subError=bad_token');
      expect(text).not.toContain('example.com');
    });

    it('leaves out codes that do not look like identifiers', () => {
      expect(describeError({ name: 'Error', code: 'https://host/path?x=1' })).toBe('name=Error');
    });

    it('copes with values that are not errors', () => {
      expect(describeError(undefined)).toBe('name=unknown');
      expect(describeError('user@example.com')).toBe('name=unknown');
      expect(describeError({})).toBe('name=unknown');
    });
  });

  describe('shouldRotate', () => {
    it('rotates only above the limit', () => {
      expect(shouldRotate(MAX_LOG_BYTES)).toBe(false);
      expect(shouldRotate(MAX_LOG_BYTES + 1)).toBe(true);
    });
  });
});
