/**
 * PER-121: with text in the XML editor that is not parsed, an action that changes the query asks once. Discard does
 * the action once, Cancel does nothing, Parse shows the text and does not do the action. Looking around does not ask.
 */
import { fakeAsync } from '@angular/core/testing';
import { ActionDriver } from './action-driver';
import { COMMAND_CASES, arrange, checkHistory } from './action-runner';
import { Action, ActionCase, Field } from './action-types';
import { NodePath } from './case-types';
import { accountQuery, attr, link } from './cases/rendered-xml';

const UNPARSED = '<fetch top="99"><entity name="lead" /></fetch>';

/** Actions that do not change the query. */
const LOOKING: string[] = ['select', 'toggle', 'expandAll', 'collapseAll', 'treeKey', 'listEntities'];

const looks = ({ action }: ActionCase): boolean => LOOKING.some(key => key in action);

// Undo, Redo and the like have no steps of their own in the table, but they change the query
const changes = (testCase: ActionCase): boolean =>
  !looks(testCase) && !('parse' in testCase.action) && testCase.undo?.length !== 0;

function arrangeWithUnparsedText(testCase: ActionCase) {
  const arranged = arrange(testCase);
  arranged.driver.editXml(UNPARSED);
  return arranged;
}

describe('actions with unparsed text in the editor', () => {
  for (const [group, cases] of COMMAND_CASES) {
    describe(group, () => {
      for (const testCase of cases.filter(changes)) {
        it(`${testCase.name}: Discard does it once`, fakeAsync(() => {
          const arranged = arrangeWithUnparsedText(testCase);
          const { driver } = arranged;

          driver.perform(testCase.action, 'discard');

          expect(driver.questions).toBe(1);
          expect(driver.state()).toEqual(testCase.expected);
          expect(driver.editorXml()).toBe(testCase.expected.xml);
          checkHistory(arranged, testCase);
          driver.destroy();
        }));

        it(`${testCase.name}: Cancel changes nothing`, fakeAsync(() => {
          const { driver, before } = arrangeWithUnparsedText(testCase);

          driver.perform(testCase.action, 'cancel');

          expect(driver.questions).toBe(1);
          expect(driver.state()).toEqual(before);
          expect(driver.editorXml()).toBe(UNPARSED);
          driver.destroy();
        }));

        it(`${testCase.name}: Parse shows the text instead`, fakeAsync(() => {
          const { driver, before } = arrangeWithUnparsedText(testCase);

          driver.perform(testCase.action, 'parse');

          expect(driver.questions).toBe(1);
          expect(driver.state().xml).toBe(UNPARSED);
          expect(driver.editorXml()).toBe(UNPARSED);
          driver.undo();
          expect(driver.state().xml).toBe(before.xml);
          driver.destroy();
        }));
      }

      for (const testCase of cases.filter(looks)) {
        it(`${testCase.name}: does not ask`, fakeAsync(() => {
          const { driver } = arrangeWithUnparsedText(testCase);

          driver.perform(testCase.action);

          expect(driver.questions).toBe(0);
          expect(driver.state()).toEqual(testCase.expected);
          driver.destroy();
        }));
      }
    });
  }

  describe('the focus after a clear button', () => {
    const fields: [string, string, NodePath, Field][] = [
      ['the alias of an attribute', accountQuery(attr('name', 'alias="a"')), 'entity/attribute', 'alias'],
      ['the alias of a link', accountQuery(link('name="contact" alias="a"')), 'entity/link-entity', 'alias'],
    ];

    for (const [name, xml, on, field] of fields) {
      it(`goes to ${name} after Discard`, fakeAsync(() => {
        const driver = ActionDriver.start();
        driver.load(xml);
        driver.perform({ select: on });
        driver.editXml(UNPARSED);
        const clear: Action = { clear: field, on };

        driver.perform(clear, 'discard');

        expect(driver.hasFocus(on, field)).toBe(true);
        driver.destroy();
      }));
    }
  });
});
