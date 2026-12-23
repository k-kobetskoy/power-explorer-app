/**
 * The action cases done with commands of the store: the same XML, selection, undo steps and question about unparsed
 * edits as the forms give (`actions.spec.ts`, `actions-unparsed.spec.ts`). After every action the old tree and the
 * store hold the same.
 */
import { fakeAsync } from '@angular/core/testing';
import { COMMAND_CASES, arrange, checkHistory } from './action-runner';
import { ActionCase } from './action-types';
import { CommandDriver } from './command-driver';

/**
 * D6 (design note of PER-236): a command is one undo step, where a field makes two. The step left is the last one
 * of the table. Emptying a pair stays two commands, as in the table.
 */
const ONE_STEP = [
  'takes the alias away when a column is written',
  'starts over when another column is typed',
  'writes the first word of an empty Between',
];

/** Actions that do not change the query. */
const LOOKING: string[] = ['select', 'toggle', 'expandAll', 'collapseAll', 'treeKey', 'listEntities'];

const UNPARSED = '<fetch top="99"><entity name="lead" /></fetch>';

const looks = ({ action }: ActionCase): boolean => LOOKING.some(key => key in action);

const changes = (testCase: ActionCase): boolean => !looks(testCase) && !('parse' in testCase.action) && testCase.undo?.length !== 0;

const withCommandSteps = (testCase: ActionCase): ActionCase => ONE_STEP.includes(testCase.name)
  ? { ...testCase, undo: testCase.undo!.slice(-1), redo: testCase.redo?.slice(-1) }
  : testCase;

const start = () => CommandDriver.start();

describe('actions done with commands', () => {
  it('has every case it gives one step', () => {
    const names = COMMAND_CASES.flatMap(([, cases]) => cases).map(testCase => testCase.name);

    expect(ONE_STEP.filter(name => !names.includes(name))).toEqual([]);
  });

  for (const [group, cases] of COMMAND_CASES) {
    describe(group, () => {
      for (const testCase of cases.map(withCommandSteps)) {
        it(testCase.name, fakeAsync(() => {
          const arranged = arrange(testCase, start);
          const { driver } = arranged;

          driver.perform(testCase.action);

          expect(driver.state()).toEqual(testCase.expected);
          expect(driver.editorXml()).toBe(testCase.expected.xml);
          expect(driver.questions).toBe(0);
          checkHistory(arranged, testCase);
          driver.destroy();
        }));
      }
    });
  }
});

describe('actions done with commands, with unparsed text in the editor', () => {
  const arrangeWithUnparsedText = (testCase: ActionCase) => {
    const arranged = arrange(testCase, start);
    arranged.driver.editXml(UNPARSED);
    return arranged;
  };

  for (const [group, cases] of COMMAND_CASES) {
    describe(group, () => {
      for (const testCase of cases.filter(changes).map(withCommandSteps)) {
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
});
