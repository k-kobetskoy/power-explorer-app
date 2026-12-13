/** What kind of host the app runs in and what it can do there */
export abstract class PlatformInfo {
  abstract readonly kind: 'desktop' | 'extension';
  abstract readonly supportsUpdates: boolean;
}
