/** Opens addresses outside the app */
export abstract class ExternalLinks {
  abstract open(url: string): void;
}
