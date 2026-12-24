import { InjectionToken } from '@angular/core';

/** The id of the session of a tab, from its injector. No default: a tab without one would share a session */
export const SESSION_ID = new InjectionToken<string>('SESSION_ID');
