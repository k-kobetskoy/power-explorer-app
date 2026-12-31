/** The checks after actions of the user. The rules themselves are in validation-parity.spec.ts. */
import { fakeAsync } from '@angular/core/testing';
import { ActionDriver } from './action-driver';
import { actionValidationCases } from './cases/action-validation.cases';

describe('checks after actions', () => {
  for (const { name, xml, server, serverThen, actions, expected } of actionValidationCases) {
    it(name, fakeAsync(() => {
      const driver = ActionDriver.start({ server });
      driver.load(xml);
      driver.answerFromNow(serverThen ?? server ?? {});

      actions.forEach(action => driver.perform(action));

      expect(driver.verdicts()).toEqual(expected);
      driver.destroy();
    }));
  }
});
