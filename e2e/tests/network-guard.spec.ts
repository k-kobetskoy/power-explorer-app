import type { Page } from '@playwright/test';
import { DISCOVERY_ORIGIN } from '../../shared/discovery';
import { expect, test } from '../support/fixtures';

const otherEnvironment = 'https://pe-e2e-guard-probe.crm.dynamics.com';

const send = (window: Page, address: string) =>
  window.evaluate(url => fetch(url).then(() => 'sent', () => 'failed'), address);

test('the app blocks a request to another Dataverse environment', async ({ window, network }) => {
  network.expectBlocked(otherEnvironment);

  expect(await send(window, `${otherEnvironment}/api/data/v9.2/WhoAmI`)).toBe('failed');

  expect((await network.blockedByApp()).map(blocked => blocked.origin)).toContain(otherEnvironment);
});

test('the app blocks discovery for anything but the list of environments', async ({ window, network }) => {
  network.expectBlocked(DISCOVERY_ORIGIN);

  expect(await send(window, `${DISCOVERY_ORIGIN}/api/data/v9.2/accounts`)).toBe('failed');

  expect((await network.blockedByApp()).map(blocked => blocked.origin)).toContain(DISCOVERY_ORIGIN);
});

// The fixture, not the test, has to fail here: this proves that a request outside the allow-list fails a test
test('a request outside the allow-list fails the test that sent it', async ({ window }) => {
  test.fail();

  await send(window, `${otherEnvironment}/api/data/v9.2/WhoAmI`);
});
