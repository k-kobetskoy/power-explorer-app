import { ElectronPlatformInfo } from './electron-platform-info';

describe('ElectronPlatformInfo', () => {
  const host = window as unknown as { electron?: unknown };

  afterEach(() => delete host.electron);

  const withPlatform = (platform: string | undefined) => {
    host.electron = { isElectron: true, platform };
    return new ElectronPlatformInfo();
  };

  it('installs updates by hand on macOS only', () => {
    expect(withPlatform('darwin').manualUpdates).toBe(true);
    expect(withPlatform('win32').manualUpdates).toBe(false);
    expect(withPlatform('linux').manualUpdates).toBe(false);
  });

  it('keeps automatic updates when the bridge does not report a platform', () => {
    expect(withPlatform(undefined).manualUpdates).toBe(false);
  });
});
