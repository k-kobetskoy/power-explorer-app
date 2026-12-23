/** Runs an action case on the real builder, for the specs that use the action tables. */
import { expect } from 'vitest';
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

/** The cases whose actions a command can do too. */
export const COMMAND_CASES: [string, ActionCase[]][] = [
  ['structure', structureCases],
  ['selection', selectionCases],
  ['fetch and entity', rootEntityCases],
  ['attribute', attributeCases],
  ['filter and order', filterOrderCases],
  ['condition', conditionCases],
  ['link-entity', linkCases],
];

export const ALL_CASES: [string, ActionCase[]][] = [...COMMAND_CASES, ['only in a field', fieldCases]];

/** What a case needs from a way of doing its actions. */
export type CaseDriver = Pick<ActionDriver,
  'load' | 'perform' | 'state' | 'undo' | 'redo' | 'editXml' | 'editorXml' | 'destroy' | 'questions' | 'previousXml'>;

export interface Arranged<T extends CaseDriver = CaseDriver> {
  driver: T;
  /** The state right before the action. */
  before: State;
  /** The XML one step before that. */
  earlier: string;
}

/** The builder where the case starts. */
export function arrange(testCase: ActionCase, start: () => CaseDriver = () => ActionDriver.start()): Arranged {
  const driver = start();
  const startXml = driver.state().xml;
  driver.load(testCase.xml);
  testCase.before?.forEach(action => driver.perform(action));
  // Actions on a node start with that node selected
  const { action } = testCase;
  const target = 'on' in action ? action.on : 'add' in action ? action.to : undefined;
  if (target) {
    driver.perform({ select: target });
  }

  return { driver, before: driver.state(), earlier: driver.previousXml ?? startXml };
}

export function checkHistory({ driver, before, earlier }: Arranged, { undo, redo, expected }: ActionCase): void {
  if (!undo) {
    return;
  }

  undo.forEach((step, index) => {
    driver.undo();
    expect({ undo: index + 1, ...driver.state() }).toEqual({ undo: index + 1, ...stateOf(step, before.xml) });
    expect(driver.editorXml()).toBe(driver.state().xml);
  });
  // The step before these is the load or the setup of the case, so the action made no other step
  driver.undo();
  expect(driver.state().xml).toBe(earlier);
  driver.redo();
  expect(driver.state().xml).toBe(before.xml);

  (redo ?? (undo.length ? [expected.selected] : [])).forEach((step, index) => {
    driver.redo();
    expect({ redo: index + 1, ...driver.state() }).toEqual({ redo: index + 1, ...stateOf(step, expected.xml) });
  });
}

function stateOf(step: Step, xml: string): State {
  return typeof step === 'string' ? { xml, selected: step } : step;
}
