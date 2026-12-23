/** What each action of the user gives: the XML, the selected node, and what Undo and Redo do after it. */
import { TestBed, fakeAsync } from '@angular/core/testing';
import { QueryStore } from '../store/query-store';
import { ALL_CASES, arrange, checkHistory } from './action-runner';
import { ActionCase } from './action-types';
import { expectSameAfterRoundTrip } from './round-trip-check';

function runActionCase(testCase: ActionCase): void {
  const arranged = arrange(testCase);
  const { driver } = arranged;

  driver.perform(testCase.action);

  expect(driver.state()).toEqual(testCase.expected);
  expect(driver.editorXml()).toBe(testCase.expected.xml);
  expect(driver.questions).toBe(0);
  expectSameAfterRoundTrip(TestBed.inject(QueryStore).state.tree);

  checkHistory(arranged, testCase);
  driver.destroy();
}

describe('actions', () => {
  it('explains every case with more than one undo step, or with another selection after Redo', () => {
    const unexplained = ALL_CASES.flatMap(([, cases]) => cases).filter(({ undo = [], redo, expected, quirk }) => {
      const last = redo?.[redo.length - 1];
      const moved = last !== undefined && (typeof last === 'string' ? last : last.selected) !== expected.selected;
      return (undo.length > 1 && !/^D[67]$/.test(quirk ?? '')) || (moved && !quirk);
    });

    expect(unexplained.map(testCase => testCase.name)).toEqual([]);
  });

  for (const [group, cases] of ALL_CASES) {
    describe(group, () => {
      for (const testCase of cases) {
        it(testCase.name, fakeAsync(() => runActionCase(testCase)));
      }
    });
  }
});
