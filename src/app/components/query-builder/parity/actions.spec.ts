/** What each action of the user gives: the XML, the selected node, and what Undo and Redo do after it. */
import { fakeAsync } from '@angular/core/testing';
import { ActionDriver } from './action-driver';
import { ActionCase, State, Step } from './action-types';
import { attributeCases } from './cases/attribute.cases';
import { conditionCases } from './cases/condition.cases';
import { fieldCases } from './cases/field.cases';
import { filterOrderCases } from './cases/filter-order.cases';
import { linkCases } from './cases/link.cases';
import { rootEntityCases } from './cases/root-entity.cases';
import { selectionCases } from './cases/selection.cases';
import { structureCases } from './cases/structure.cases';

const groups: [string, ActionCase[]][] = [
  ['structure', structureCases],
  ['selection', selectionCases],
  ['fetch and entity', rootEntityCases],
  ['attribute', attributeCases],
  ['filter and order', filterOrderCases],
  ['condition', conditionCases],
  ['link-entity', linkCases],
  ['only in a field', fieldCases],
];

export function runActionCase(testCase: ActionCase): void {
  const driver = ActionDriver.start();
  const startXml = driver.state().xml;
  driver.load(testCase.xml);
  testCase.before?.forEach(action => driver.perform(action));
  if ('on' in testCase.action) {
    driver.perform({ select: testCase.action.on });
  }
  const before = driver.state();
  const earlier = driver.previousXml ?? startXml;

  driver.perform(testCase.action);

  expect(driver.state()).toEqual(testCase.expected);
  expect(driver.editorXml()).toBe(testCase.expected.xml);
  expect(driver.questions).toBe(0);

  if (testCase.undo) {
    checkHistory(driver, testCase, before.xml, earlier);
  }
  driver.destroy();
}

function checkHistory(driver: ActionDriver, { undo, redo, expected }: ActionCase, before: string, earlier: string): void {
  undo.forEach((step, index) => {
    driver.undo();
    expect({ undo: index + 1, ...driver.state() }).toEqual({ undo: index + 1, ...stateOf(step, before) });
    expect(driver.editorXml()).toBe(driver.state().xml);
  });
  // The step before these is the load or the setup of the case, so the action made no other step
  driver.undo();
  expect(driver.state().xml).toBe(earlier);
  driver.redo();
  expect(driver.state().xml).toBe(before);

  (redo ?? (undo.length ? [expected.selected] : [])).forEach((step, index) => {
    driver.redo();
    expect({ redo: index + 1, ...driver.state() }).toEqual({ redo: index + 1, ...stateOf(step, expected.xml) });
  });
}

function stateOf(step: Step, xml: string): State {
  return typeof step === 'string' ? { xml, selected: step } : step;
}

describe('actions', () => {
  it('explains every case with more than one undo step, or with another selection after Redo', () => {
    const unexplained = groups.flatMap(([, cases]) => cases).filter(({ undo = [], redo, expected, quirk }) => {
      const last = redo?.[redo.length - 1];
      const moved = last !== undefined && (typeof last === 'string' ? last : last.selected) !== expected.selected;
      return (undo.length > 1 && !/^D[67]$/.test(quirk ?? '')) || (moved && !quirk);
    });

    expect(unexplained.map(testCase => testCase.name)).toEqual([]);
  });

  for (const [group, cases] of groups) {
    describe(group, () => {
      for (const testCase of cases) {
        it(testCase.name, fakeAsync(() => runActionCase(testCase)));
      }
    });
  }
});
