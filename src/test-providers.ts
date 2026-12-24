import { SESSION_ID } from './app/services/session-id';
import { QUERY_TAB_SERVICES } from './app/tabs/query-tab-providers';
import { FIRST_SESSION_ID } from '../shared/sessions';

// Every spec gets the services a tab has, from the list the app uses. `HttpClient` is left to the specs
export default [{ provide: SESSION_ID, useValue: FIRST_SESSION_ID }, ...QUERY_TAB_SERVICES];
