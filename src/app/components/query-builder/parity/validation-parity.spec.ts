import { BuilderDriver, ruleIds } from './builder-driver';
import { Expectation, ErrorsByNode, ExpectedError, ParityCase, ReportedError, RuleCases } from './case-types';
import { SCENARIOS } from './cases/checking-scenarios.cases';
import { CONDITION_RULES } from './cases/condition-rules.cases';
import { NAME_RULES } from './cases/metadata-rules.cases';
import { STRUCTURE_RULES } from './cases/structure-rules.cases';
import { VALUE_RULES } from './cases/value-rules.cases';

const RULES: RuleCases[] = [...STRUCTURE_RULES, ...VALUE_RULES, ...NAME_RULES, ...CONDITION_RULES];

/** What Execute lists, when the case does not say: not the consequence errors and not the turned-off nodes. */
function listedByExecute(errors: ErrorsByNode<ExpectedError>): ErrorsByNode {
  return Object.fromEntries(Object.entries(errors)
    .map(([path, ofNode]) => [path, ofNode.filter(error => !error.consequence && !error.off).map(reported)] as const)
    .filter(([, ofNode]) => ofNode.length > 0));
}

function reported(expected: ExpectedError): ReportedError {
  const error = { ...expected };
  delete error.consequence;
  delete error.off;
  return error;
}

// The rules decide which errors a node has, not their order
function inAnyOrder(errors: ErrorsByNode): ErrorsByNode {
  const key = (error: ReportedError) => `${error.field ?? ''} ${error.message}`;
  return Object.fromEntries(Object.entries(errors)
    .map(([path, ofNode]) => [path, [...ofNode].sort((a, b) => key(a).localeCompare(key(b)))]));
}

function expectState(driver: BuilderDriver, expected: Expectation, step: string): void {
  const errors = expected.errors ?? {};
  const actual = {
    errors: inAnyOrder(driver.errors()),
    executeErrors: inAnyOrder(driver.executeErrors()),
    checking: driver.checking(),
    canExecute: driver.canExecute(),
  };
  const requests = driver.takeRequests();

  expect.soft(actual, step).toEqual({
    errors: inAnyOrder(Object.fromEntries(Object.entries(errors).map(([path, ofNode]) => [path, ofNode.map(reported)]))),
    executeErrors: inAnyOrder(expected.executeErrors ?? listedByExecute(errors)),
    checking: [...expected.checking ?? []].sort(),
    canExecute: expected.canExecute,
  });
  if (expected.requests) {
    expect.soft(requests, `requests ${step}`).toEqual([...expected.requests].sort());
  }
}

function run({ xml, environment, server, expected, then = [] }: ParityCase): void {
  const driver = BuilderDriver.start({ environment, server });

  expect(driver.load(xml).errors).toEqual([]);
  expectState(driver, expected, 'after Parse');

  then.forEach((step, index) => {
    driver.apply(step.event);
    expectState(driver, step.expected, `after step ${index + 1}: ${JSON.stringify(step.event)}`);
  });
}

describe('Validation parity: XML and metadata in, errors and Execute out', () => {
  it('has a valid and an erroneous case for every rule', () => {
    const covered = RULES.filter(({ valid, error }) => valid.length > 0 && error.length > 0).map(({ rule }) => rule);

    expect(covered.sort()).toEqual(ruleIds().sort());
  });

  for (const { rule, valid, error, boundary } of RULES) {
    describe(`rule ${rule}`, () => {
      for (const parityCase of valid) {
        it(`accepts ${parityCase.name}`, () => {
          expect(parityCase.expected).toEqual(expect.objectContaining({ canExecute: true }));
          expect(parityCase.expected.errors).toBeUndefined();
          run(parityCase);
        });
      }

      for (const parityCase of error) {
        it(`rejects ${parityCase.name}`, () => {
          expect(parityCase.expected.canExecute).toBe(false);
          expect(Object.keys(parityCase.expected.errors ?? {}).length).toBeGreaterThan(0);
          run(parityCase);
        });
      }

      for (const parityCase of boundary) {
        it(`at the edge: ${parityCase.name}`, () => run(parityCase));
      }
    });
  }

  for (const { topic, cases } of SCENARIOS) {
    describe(topic, () => {
      for (const parityCase of cases) {
        it(parityCase.name, () => run(parityCase));
      }
    });
  }
});
