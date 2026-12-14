import { isTrustedAppUrl, isTrustedFrame } from '../../../shared/trusted-sender';

describe('trusted sender', () => {
  const dev = 'http://localhost:4200';

  describe('isTrustedAppUrl with a dev server', () => {
    it('accepts the dev origin on any path', () => {
      expect(isTrustedAppUrl('http://localhost:4200/', dev)).toBeTrue();
      expect(isTrustedAppUrl('http://localhost:4200/querybuilder?x=1', dev)).toBeTrue();
    });

    it('rejects another port, host or scheme', () => {
      expect(isTrustedAppUrl('http://localhost:4201/', dev)).toBeFalse();
      expect(isTrustedAppUrl('http://example.com:4200/', dev)).toBeFalse();
      expect(isTrustedAppUrl('https://localhost:4200/', dev)).toBeFalse();
    });

    it('rejects the app scheme', () => {
      expect(isTrustedAppUrl('pe-app://bundle/', dev)).toBeFalse();
    });
  });

  describe('isTrustedAppUrl without a dev server', () => {
    it('accepts the app scheme on its host', () => {
      expect(isTrustedAppUrl('pe-app://bundle/', undefined)).toBeTrue();
      expect(isTrustedAppUrl('pe-app://bundle/querybuilder', undefined)).toBeTrue();
    });

    it('rejects another host, file: and the dev server', () => {
      expect(isTrustedAppUrl('pe-app://other/', undefined)).toBeFalse();
      expect(isTrustedAppUrl('file:///C:/app/index.html', undefined)).toBeFalse();
      expect(isTrustedAppUrl('http://localhost:4200/', undefined)).toBeFalse();
    });

    it('rejects an address that does not parse', () => {
      expect(isTrustedAppUrl('not a url', undefined)).toBeFalse();
      expect(isTrustedAppUrl('', dev)).toBeFalse();
    });
  });

  describe('isTrustedFrame', () => {
    it('accepts a top frame on a trusted page', () => {
      expect(isTrustedFrame({ url: 'pe-app://bundle/', parent: null }, undefined)).toBeTrue();
    });

    it('rejects a nested frame, even on a trusted page', () => {
      expect(isTrustedFrame({ url: 'pe-app://bundle/', parent: {} }, undefined)).toBeFalse();
    });

    it('rejects a top frame on an untrusted page', () => {
      expect(isTrustedFrame({ url: 'https://example.com/', parent: null }, undefined)).toBeFalse();
    });

    it('rejects a missing frame', () => {
      expect(isTrustedFrame(null, undefined)).toBeFalse();
      expect(isTrustedFrame(undefined, dev)).toBeFalse();
    });

    it('rejects a frame whose URL cannot be read', () => {
      const frame = { get url(): string { throw new Error('destroyed'); }, parent: null };
      expect(isTrustedFrame(frame, undefined)).toBeFalse();
    });
  });
});
