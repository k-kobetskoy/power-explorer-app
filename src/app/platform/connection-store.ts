import { Observable } from 'rxjs';
import type { ConnectResult } from '../../../electron/connect-environment';
import { EnvironmentModel } from '../models/environment-model';

/** Saved environments and the environment the app is connected to */
export abstract class ConnectionStore {
  abstract getEnvironments(): Promise<EnvironmentModel[]>;
  /**
   * Makes the environment active and puts it first among the saved ones, after it has answered the account.
   * A failure changes neither and says why.
   */
  abstract connect(environment: EnvironmentModel): Promise<ConnectResult>;
  /** Forgets a saved environment */
  abstract remove(environment: EnvironmentModel): Promise<void>;
  /** Emits when a running `connect` starts an interactive sign-in */
  abstract readonly signInStarted$: Observable<void>;
  abstract getActive(): Promise<EnvironmentModel | null>;
  /** Emits when the host reports that the active environment changed (null: disconnected) */
  abstract readonly activeChanged$: Observable<EnvironmentModel | null>;
}
