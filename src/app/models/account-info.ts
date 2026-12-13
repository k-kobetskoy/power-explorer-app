/**
 * The signed-in account as the main process sends it. Only the fields the renderer reads are listed.
 */
export interface AccountInfo {
  name?: string;
  /** Sent by the desktop build; the extension has the name only */
  homeAccountId?: string;
  username?: string;
}
