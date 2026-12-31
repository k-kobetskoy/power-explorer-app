export interface UpdateInfo {
  version: string;
  releaseDate?: string;
  releaseName?: string;
  releaseNotes?: string;
}

/** Application updates; only used when `PlatformInfo.supportsUpdates` is true */
export abstract class Updater {
  abstract checkForUpdates(): Promise<any>;
  /** Returns a function that removes the listener */
  abstract onUpdateAvailable(callback: (info: UpdateInfo) => void): () => void;
  abstract onUpdateError(callback: (error: string) => void): () => void;
}
