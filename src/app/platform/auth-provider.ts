import { Observable } from 'rxjs';
import { AccountInfo } from '../models/account-info';
import { EnvironmentModel } from '../models/environment-model';

export interface TokenResult {
  success: boolean;
  accessToken?: string;
  /** No token until the user signs in again */
  loginRequired?: boolean;
  /** The identity provider declined this account; signing in with another may help */
  refused?: boolean;
  error?: string;
}

export interface LoginResult {
  success: boolean;
  account?: AccountInfo;
  error?: string;
}

/**
 * Where access tokens and the signed-in account come from.
 * Tokens are Bearer tokens that the HTTP interceptor puts into the Authorization header.
 */
export abstract class AuthProvider {
  /** Token for requests to the given environment */
  abstract getToken(environment: EnvironmentModel): Promise<TokenResult>;
  abstract login(environment: EnvironmentModel): Promise<LoginResult>;
  /** Signs in an account without an environment, enough to discover the environments it can open */
  abstract signIn(): Promise<LoginResult>;
  abstract logout(): Promise<void>;
  abstract getActiveAccount(): Promise<AccountInfo | null>;
  /** Emits when the host reports that the active account changed (null: signed out) */
  abstract readonly activeAccountChanged$: Observable<AccountInfo | null>;
  /** Completes an authorization redirect, for platforms that sign in through one */
  abstract handleRedirect(params: Record<string, string>): Promise<boolean>;
}
