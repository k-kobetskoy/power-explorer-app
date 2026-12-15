import { EnvironmentProviders, Provider } from '@angular/core';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';

/**
 * Providers for unit tests of the query builder services (node tree, rendering, parsing).
 * The session store is empty (no environment, no account), so the server-backed validators never issue an HTTP request.
 */
export function provideQueryBuilderTesting(): (Provider | EnvironmentProviders)[] {
  return [
    provideHttpClient(withXhr()),
    provideHttpClientTesting(),
  ];
}
