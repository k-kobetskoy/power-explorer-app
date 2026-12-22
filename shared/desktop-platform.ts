/**
 * What the desktop app does differently on each operating system.
 * Plain functions with the platform as a parameter, so both processes and the specs can use them.
 */

export type UpdateMode = 'automatic' | 'manual';

export type ZoomCommand = 'in' | 'out' | 'reset';

export type ApplicationMenuRole = 'appMenu' | 'editMenu';

/** The page a user opens to download a new version by hand */
export const RELEASES_PAGE_URL = 'https://github.com/k-kobetskoy/power-explorer-releases/releases/latest';

export function isMacOs(platform: string): boolean {
    return platform === 'darwin';
}

/** An ad-hoc signed app cannot install an update on macOS (Squirrel.Mac checks the signature), so the user does it by hand */
export function updateModeFor(platform: string): UpdateMode {
    return isMacOs(platform) ? 'manual' : 'automatic';
}

/** Windows and Linux have no application menu. macOS needs one, or Cmd+C, Cmd+V and the like stop working in fields */
export function applicationMenuRolesFor(platform: string): readonly ApplicationMenuRole[] | null {
    return isMacOs(platform) ? ['appMenu', 'editMenu'] : null;
}

export interface ZoomKeyInput {
    key: string;
    control: boolean;
    meta: boolean;
    alt: boolean;
}

/** Zoom uses Cmd on macOS and Ctrl elsewhere. Alt is excluded because AltGr arrives as Ctrl+Alt and types characters */
export function zoomCommandFor(input: ZoomKeyInput, platform: string): ZoomCommand | undefined {
    const mac = isMacOs(platform);
    const modifierHeld = mac ? input.meta && !input.control : input.control && !input.meta;
    if (!modifierHeld || input.alt) return undefined;

    // The numpad keys report the same '+', '-' and '0'
    if (input.key === '+' || input.key === '=') return 'in';
    if (input.key === '-') return 'out';
    if (input.key === '0') return 'reset';
    return undefined;
}
