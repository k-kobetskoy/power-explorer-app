/**
 * Common types for the Electron part of the application
 */

// Environment model type
// Always complete: toEnvironmentModel, discovery and the stores all produce non-empty strings
export interface EnvironmentModel {
  url: string;
  apiUrl: string;
  friendlyName: string;
  urlName: string;
}

// The signed-in account as the main process sends it. Only the fields the renderer reads are listed.
export interface AccountInfo {
  name?: string;
  /** Sent by the desktop build; the extension has the name only */
  homeAccountId?: string;
  username?: string;
}

// Authentication response
export interface AuthResponse {
  success: boolean;
  account?: any;
  error?: string;
}

// Token response
export interface TokenResponse {
  success: boolean;
  accessToken?: string;
  loginRequired?: boolean; // no token until the user signs in again
  refused?: boolean; // Microsoft declined this account; signing in with another may help
  error?: string;
}

// Environments response
export interface EnvironmentsResponse {
  success: boolean;
  environments?: EnvironmentModel[];
  environment?: EnvironmentModel;
  error?: string;
}

// Environment response
export interface EnvironmentResponse {
  success: boolean;
  environment?: EnvironmentModel | null;
  error?: string;
}

// Generic success/error response
export interface GenericResponse {
  success: boolean;
  error?: string;
} 