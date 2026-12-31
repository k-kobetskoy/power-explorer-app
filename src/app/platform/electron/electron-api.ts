import { ElectronAPI } from '../../types/electron.d';

/** The bridge exposed by the preload script, or null outside Electron. Only the Electron providers read it. */
export function getElectronApi(): ElectronAPI | null {
  return (typeof window !== 'undefined' && window.electron) || null;
}

export function requireElectronApi(): ElectronAPI {
  const api = getElectronApi();
  if (!api) {
    throw { success: false, error: 'Not available in web environment' };
  }
  return api;
}
