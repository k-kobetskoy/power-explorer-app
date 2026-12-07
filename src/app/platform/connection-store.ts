import { Observable } from 'rxjs';
import { EnvironmentModel } from '../models/environment-model';

/** Steps of connect(), for showing progress */
export type ConnectStage = 'checking' | 'waiting-for-browser' | 'done' | 'failed';

/** Saved environments and the environment the app is connected to */
export abstract class ConnectionStore {
  abstract getEnvironments(): Promise<EnvironmentModel[]>;
  /** Makes the environment active; resolves to whether the host accepted it */
  abstract connect(environment: EnvironmentModel): Promise<boolean>;
  /** Emits the step the latest connect() has reached */
  abstract readonly connectStage$: Observable<ConnectStage>;
  abstract getActive(): Promise<EnvironmentModel | null>;
  /** Emits when the host reports that the active environment changed (null: disconnected) */
  abstract readonly activeChanged$: Observable<EnvironmentModel | null>;
}
