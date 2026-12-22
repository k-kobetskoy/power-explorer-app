/** What kind of host the app runs in and what it can do there */
export abstract class PlatformInfo {
  abstract readonly kind: 'desktop' | 'extension';
  abstract readonly supportsUpdates: boolean;
  /** True when the app cannot install an update itself: it only tells the user and links to the release page */
  abstract readonly manualUpdates: boolean;
}
