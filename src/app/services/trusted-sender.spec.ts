import { isTrustedAppUrl, isTrustedFrame } from '../../../shared/trusted-sender';

describe('trusted sender', () => {
  const dev = 'http://localhost:4200';

  describe('isTrustedAppUrl with a dev server', () => {
    it('accepts the dev origin on any path', () => {
      expect(isTrustedAppUrl('http://localhost:4200/', dev)).toBe(true);
      expect(isTrustedAppUrl('http://localhost:4200/querybuilder?x=1', dev)).toBe(true);
    });

    it('rejects another port, host or scheme', () => {
      expect(isTrustedAppUrl('http://localhost:4201/', dev)).toBe(false);
      expect(isTrustedAppUrl('http://example.com:4200/', dev)).toBe(false);
      expect(isTrustedAppUrl('https://localhost:4200/', dev)).toBe(false);
    });

    it('rejects the app scheme', () => {
      expect(isTrustedAppUrl('pe-app://bundle/', dev)).toBe(false);
    });
  });

  describe('isTrustedAppUrl without a dev server', () => {
    it('accepts the app scheme on its host', () => {
      expect(isTrustedAppUrl('pe-app://bundle/', undefined)).toBe(true);
      expect(isTrustedAppUrl('pe-app://bundle/querybuilder', undefined)).toBe(true);
    });

    it('rejects another host, file: and the dev server', () => {
      expect(isTrustedAppUrl('pe-app://other/', undefined)).toBe(false);
      expect(isTrustedAppUrl('file:///C:/app/index.html', undefined)).toBe(false);
      expect(isTrustedAppUrl('http://localhost:4200/', undefined)).toBe(false);
    });

    it('rejects an address that does not parse', () => {
      expect(isTrustedAppUrl('not a url', undefined)).toBe(false);
      expect(isTrustedAppUrl('', dev)).toBe(false);
    });
  });

  describe('isTrustedFrame', () => {
    it('accepts a top frame on a trusted page', () => {
      expect(isTrustedFrame({ url: 'pe-app://bundle/', parent: null }, undefined)).toBe(true);
    });

    it('rejects a nested frame, even on a trusted page', () => {
      expect(isTrustedFrame({ url: 'pe-app://bundle/', parent: {} }, undefined)).toBe(false);
    });

    it('rejects a top frame on an untrusted page', () => {
      expect(isTrustedFrame({ url: 'https://example.com/', parent: null }, undefined)).toBe(false);
    });

    it('rejects a missing frame', () => {
      expect(isTrustedFrame(null, undefined)).toBe(false);
      expect(isTrustedFrame(undefined, dev)).toBe(false);
    });

    it('rejects a frame whose URL cannot be read', () => {
      const frame = { get url(): string { throw new Error('destroyed'); }, parent: null };
      expect(isTrustedFrame(frame, undefined)).toBe(false);
    });
  });
});
