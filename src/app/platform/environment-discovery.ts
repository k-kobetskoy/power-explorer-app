import type { DiscoveryResult } from '../../../shared/discovery';

/** The environments the signed-in account can open */
export abstract class EnvironmentDiscovery {
  /** Asks the discovery service anew on every call; a failure is part of the result */
  abstract discover(): Promise<DiscoveryResult>;
}
