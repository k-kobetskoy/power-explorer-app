import { applicationMenuRolesFor, updateModeFor, zoomCommandFor, ZoomKeyInput } from '../../../../shared/desktop-platform';

describe('desktop platform rules', () => {
  const keys = (key: string, held: Partial<ZoomKeyInput> = {}): ZoomKeyInput =>
    ({ key, control: false, meta: false, alt: false, ...held });

  describe('application menu', () => {
    it('has an app and an edit menu on macOS', () => {
      expect(applicationMenuRolesFor('darwin')).toEqual(['appMenu', 'editMenu']);
    });

    it('has no menu on Windows and Linux', () => {
      expect(applicationMenuRolesFor('win32')).toBeNull();
      expect(applicationMenuRolesFor('linux')).toBeNull();
    });
  });

  describe('update mode', () => {
    it('is manual on macOS and automatic elsewhere', () => {
      expect(updateModeFor('darwin')).toBe('manual');
      expect(updateModeFor('win32')).toBe('automatic');
      expect(updateModeFor('linux')).toBe('automatic');
    });

    it('is automatic when the platform is unknown', () => {
      expect(updateModeFor('')).toBe('automatic');
    });
  });

  describe('zoom', () => {
    it('uses Cmd on macOS', () => {
      expect(zoomCommandFor(keys('=', { meta: true }), 'darwin')).toBe('in');
      expect(zoomCommandFor(keys('+', { meta: true }), 'darwin')).toBe('in');
      expect(zoomCommandFor(keys('-', { meta: true }), 'darwin')).toBe('out');
      expect(zoomCommandFor(keys('0', { meta: true }), 'darwin')).toBe('reset');
    });

    it('ignores Ctrl on macOS', () => {
      expect(zoomCommandFor(keys('=', { control: true }), 'darwin')).toBeUndefined();
      expect(zoomCommandFor(keys('0', { control: true, meta: true }), 'darwin')).toBeUndefined();
    });

    it('uses Ctrl on Windows and Linux', () => {
      for (const platform of ['win32', 'linux']) {
        expect(zoomCommandFor(keys('=', { control: true }), platform)).toBe('in');
        expect(zoomCommandFor(keys('-', { control: true }), platform)).toBe('out');
        expect(zoomCommandFor(keys('0', { control: true }), platform)).toBe('reset');
      }
    });

    it('ignores Cmd or the Windows key on Windows and Linux', () => {
      expect(zoomCommandFor(keys('=', { meta: true }), 'win32')).toBeUndefined();
      expect(zoomCommandFor(keys('=', { control: true, meta: true }), 'win32')).toBeUndefined();
    });

    it('ignores AltGr (Ctrl+Alt) and unrelated keys', () => {
      expect(zoomCommandFor(keys('=', { control: true, alt: true }), 'win32')).toBeUndefined();
      expect(zoomCommandFor(keys('=', { meta: true, alt: true }), 'darwin')).toBeUndefined();
      expect(zoomCommandFor(keys('a', { control: true }), 'win32')).toBeUndefined();
      expect(zoomCommandFor(keys('='), 'win32')).toBeUndefined();
    });
  });
});
