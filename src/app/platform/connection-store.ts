import { Observable } from 'rxjs';
import type { ConnectResult } from '../../../shared/connect-environment';
import { EnvironmentModel } from '../models/environment-model';

/** The environment of a session, null when it is disconnected */
export interface SessionEnvironment {
  sessionId: string;
  environment: EnvironmentModel | null;
}

/** Saved environments, shared by the sessions, and the environment each session is connected to */
export abstract class ConnectionStore {
  abstract getEnvironments(): Promise<EnvironmentModel[]>;
  /**
   * Makes the environment the one of the session and puts it first among the saved ones, after it has answered
   * the account. A failure changes neither and says why.
   */
  abstract connect(sessionId: string, environment: EnvironmentModel): Promise<ConnectResult>;
  /** Forgets a saved environment. Sessions connected to it stay connected */
  abstract remove(environment: EnvironmentModel): Promise<void>;
  /** Emits the session id when a running `connect` starts an interactive sign-in */
  abstract readonly signInStarted$: Observable<string>;
  abstract getActive(sessionId: string): Promise<EnvironmentModel | null>;
  /** Emits when the host reports that the environment of a session changed */
  abstract readonly activeChanged$: Observable<SessionEnvironment>;
}
