/**
 * The new validation against the one of the app, step by step: slow and failed requests, a sign-in that is awaited,
 * Reload and another environment. Each side has its own TestBed, so each makes its own requests.
 *
 * With every request answered the two are the same. While an answer is awaited they may differ, by the ids of
 * section 8 of the design (PER-236): the new one shows what it knows (D3), or it waits where the old one gives
 * a verdict on old or missing data (D2, D4). It never lets the query run earlier than the old one. The new side
 * makes no request the old one has not made by then.
 */
import { TestBed } from '@angular/core/testing';
import { EnvironmentName, ParityEvent, RequestKind, ServerAnswer, ServerBehaviour } from '../parity/case-types';
import {
  account, aggregateAccount, attribute, condition, contactLink, fetchOf, filter, order
} from '../parity/cases/case-xml';
import { SCENARIOS } from '../parity/cases/checking-scenarios.cases';
import { FakeDataverse } from '../parity/fake-dataverse';
import { setAttributes } from '../core/tree-operations';
import { indexOf } from '../core/tree-index';
import { NodeTreeService } from './node-tree.service';
import { OldValidationDriver } from './old-validation-testing';
import { NewDriver, Outcome, oldOutcomeOf, watchAnswers } from './tree-validation-testing';

interface Run {
  xml: string;
  environment?: EnvironmentName;
  server?: ServerBehaviour;
  events: ParityEvent[];
  /**
   * Nodes that need no list, and so have their verdict at once. The old validation waits for the name of the entity
   * on them too (D3).
   */
  judgedAtOnce?: string[];
}

interface Step {
  outcome: Outcome;
  requests: string[];
  unanswered: boolean;
}

type Difference = 'D2 or D4' | 'D3';

interface Compared {
  old: Step[];
  current: Step[];
  /** The ids of the differences seen on each step. */
  differences: Difference[][];
}

interface Driver {
  load(xml: string): unknown;
  apply(event: ParityEvent): void;
  takeRequests(): string[];
}

function record(driver: Driver, outcome: () => Outcome, { xml, events }: Run): Step[] {
  const answers = watchAnswers();
  const step = (): Step => ({ outcome: outcome(), requests: driver.takeRequests(), unanswered: answers.unanswered() });

  driver.load(xml);
  return [step(), ...events.map(event => {
    answers.beforeEvent(event);
    driver.apply(event);
    return step();
  })];
}

const errorsAt = (outcome: Outcome, path: string) => outcome.errors.find(([at]) => at === path)?.[1] ?? [];

/** What differs between the two while an answer is awaited, node by node. A difference of no known kind fails. */
function allowedDifferences(old: Outcome, current: Outcome, step: string, judgedAtOnce: readonly string[]): Difference[] {
  const ids = new Set<Difference>();
  const paths = new Set([...old.errors, ...current.errors].map(([path]) => path).concat(old.checking, current.checking));

  for (const path of paths) {
    const before = errorsAt(old, path);
    const after = errorsAt(current, path);
    const waited = old.checking.includes(path);
    const waits = current.checking.includes(path);
    if (waited === waits && JSON.stringify(before) === JSON.stringify(after)) {
      continue;
    }

    if (waited && before.length === 0 && (after.length > 0 || (!waits && judgedAtOnce.includes(path)))) {
      ids.add('D3');
      continue;
    }
    expect(waits, `${step}, ${path}: a difference on a node the new validation does not wait for`).toBe(true);
    const added = after.filter(error => !before.some(other => JSON.stringify(other) === JSON.stringify(error)));
    expect(waited ? [] : added, `${step}, ${path}: errors the old validation does not have`).toEqual([]);
    ids.add('D2 or D4');
  }

  if (current.canExecute) {
    expect(old.canExecute, `${step}: the query can run earlier than before`).toBe(true);
  }
  return [...ids].sort();
}

/** The requests the new side made and the old one did not, each counted as often as it was made. */
function extraRequests(old: readonly string[], current: readonly string[]): string[] {
  const left = [...old];
  return current.filter(request => {
    const at = left.indexOf(request);
    if (at < 0) {
      return true;
    }
    left.splice(at, 1);
    return false;
  });
}

function compare(run: Run): Compared {
  const { environment, server } = run;
  const oldDriver = OldValidationDriver.start({ environment, server });
  const old = record(oldDriver, () => oldOutcomeOf(oldDriver), run);

  TestBed.resetTestingModule();
  const newDriver = NewDriver.start({ environment, server });
  const current = record(newDriver, () => newDriver.outcome(), run);
  TestBed.resetTestingModule();

  const oldRequests: string[] = [];
  const newRequests: string[] = [];
  const differences = current.map((step, number) => {
    const name = number ? `after step ${number}: ${JSON.stringify(run.events[number - 1])}` : 'after Parse';
    oldRequests.push(...old[number].requests);
    newRequests.push(...step.requests);
    expect.soft(extraRequests(oldRequests, newRequests), `requests ${name}`).toEqual([]);
    expect(step.unanswered, name).toBe(old[number].unanswered);
    if (!step.unanswered) {
      expect.soft(step.outcome, name).toEqual(old[number].outcome);
      return [];
    }
    return allowedDifferences(old[number].outcome, step.outcome, name, run.judgedAtOnce ?? []);
  });

  return { old, current, differences };
}

const GUID = '00000000-0000-0000-0000-000000000001';

/** Needs all four lists. Without an error of its own, so that only the lists keep it from running. */
const VALID_LISTS = account(
  order('attribute="name"')
  + attribute('name="name"')
  + contactLink('alias="c"', attribute('name="fullname"'))
  + filter(condition(`attribute="accountid" operator="under" value="${GUID}"`)
    + condition('attribute="numberofemployees" operator="eq" value="1"')
    + condition('attribute="name" operator="eq" valueof="c.fullname"')));

/** The same lists, with errors that need a list and errors that need none. */
const WRONG_LISTS = fetchOf('top="0"', '<entity name="account">'
  + order('attribute="tags"')
  + attribute('name="name" alias="1a"')
  + attribute('name="nosuch"')
  + contactLink('alias="c"', attribute('name="fullname"'))
  + filter(condition('attribute="name" operator="under" value="x"')
    + condition('attribute="numberofemployees" operator="eq" value="abc"')
    + condition('attribute="numberofemployees" operator="eq" valueof="c.fullname"'))
  + '</entity>');

const AGGREGATE = aggregateAccount(attribute('name="name" alias="s" aggregate="sum"') + order('alias="s"'));

const MATRIX: Omit<Run, 'events' | 'server'>[] = [
  { xml: VALID_LISTS },
  { xml: WRONG_LISTS },
  // An order by alias has no column, so no list says anything about it
  { xml: AGGREGATE, judgedAtOnce: ['entity/order'] }
];

/** An answer, then a Reload and another environment, each first with the list awaited again. */
function eventsFor(kind: RequestKind, answer: ServerAnswer): ParityEvent[] {
  const answered: ParityEvent = { server: {} };
  const again: ParityEvent = { server: { [kind]: answer } };
  return [
    answered, { signInCompleted: true },
    again, { reload: true }, answered,
    again, { environment: 'other' }, answered,
    again, { environment: 'main' }, answered,
    { reload: true }
  ];
}

const TIMEOUT = 120_000;

describe('TreeValidationService against the validation of the app', () => {
  describe('the scenario cases', () => {
    for (const { topic, cases } of SCENARIOS) {
      for (const { name, xml, environment, server, then = [] } of cases) {
        it(`${topic}: ${name}`, () => {
          compare({ xml, environment, server, events: then.map(step => step.event) });
        }, TIMEOUT);
      }
    }
  });

  describe('each kind of list that is awaited, failed or behind a sign-in', () => {
    const seen = new Set<Difference>();

    for (const kind of ['entities', 'columns', 'joinColumns', 'hierarchyKeys'] as const) {
      for (const answer of ['wait', 'fail', 'signIn'] as const) {
        it(`${kind}: ${answer}`, () => {
          for (const query of MATRIX) {
            const { differences } = compare({ ...query, server: { [kind]: answer }, events: eventsFor(kind, answer) });
            differences.flat().forEach(id => seen.add(id));
          }
        }, TIMEOUT);
      }
    }

    afterAll(() => expect([...seen].sort()).toEqual(['D2 or D4', 'D3']));
  });

  describe('the differences while an answer is awaited', () => {
    const nameColumn = account(attribute('name="name"'));
    const errorsOf = ({ errors }: Outcome) => Object.fromEntries(errors);
    const at = (field: string, message: string) => ({ field, message });

    it('D3: a node with one slow rule shows the errors that are known', () => {
      const { old, current, differences } = compare({
        xml: account(attribute('name="name" alias="1a"')), server: { columns: 'wait' }, events: []
      });

      expect(differences).toEqual([['D3']]);
      expect(old[0].outcome).toEqual(expect.objectContaining({ errors: [], checking: ['entity/attribute'], canExecute: false }));
      expect(errorsOf(current[0].outcome)).toEqual({ 'entity/attribute': [at('alias', expect.stringContaining('Alias must start'))] });
      expect(current[0].outcome).toEqual(expect.objectContaining({ checking: ['entity/attribute'], canExecute: false }));
    });

    it('D4: a Reload with slow columns waits instead of using the old ones', () => {
      const { old, current, differences } = compare({
        xml: nameColumn, events: [{ server: { columns: 'wait' } }, { reload: true }]
      });

      expect(differences).toEqual([[], [], ['D2 or D4']]);
      expect(old[2].outcome).toEqual({ errors: [], executeErrors: [], checking: [], canExecute: true });
      expect(current[2].outcome).toEqual({ errors: [], executeErrors: [], checking: ['entity/attribute'], canExecute: false });
    });

    it('D2: a Reload with a slow entity list has no error on the columns', () => {
      const { old, current, differences } = compare({
        xml: nameColumn, events: [{ server: { entities: 'wait' } }, { reload: true }]
      });

      expect(differences).toEqual([[], [], ['D2 or D4']]);
      expect(errorsOf(old[2].outcome)).toEqual({ 'entity/attribute': [at('name', 'Parent entity is not valid')] });
      expect(old[2].outcome.checking).toEqual(['entity']);
      expect(current[2].outcome).toEqual({
        errors: [], executeErrors: [], checking: ['entity', 'entity/attribute'], canExecute: false
      });
    });

    it('D2: a failed check is "checking" again while a Reload is on its way', () => {
      const { old, current, differences } = compare({
        xml: nameColumn, server: { entities: 'fail' }, events: [{ server: { entities: 'wait' } }, { reload: true }]
      });

      expect(differences).toEqual([[], [], ['D2 or D4']]);
      expect(errorsOf(old[2].outcome)).toEqual({
        'entity': [at('name', 'Could not check: *')],
        'entity/attribute': [at('name', 'Parent entity could not be checked')]
      });
      expect(current[2].outcome).toEqual({
        errors: [], executeErrors: [], checking: ['entity', 'entity/attribute'], canExecute: false
      });
    });
  });

  // Not one of D1 to D9: the old validators each wait for their own retry, the new ones read one list
  describe('a list that is asked for again after an edit', () => {
    const xml = account(contactLink());
    const couldNotCheck = { field: 'name', message: 'Could not check: *' };

    it('is used by every node that needs it, where the old validation updates only the edited one', () => {
      const old = OldValidationDriver.start({ server: { entities: 'fail' } });
      old.load(xml);
      old.apply({ server: {} });
      const entityName = TestBed.inject(NodeTreeService).getNodeTree().value.root.next!.findAttribute('name')!;
      for (const typed of ['accoun', 'account']) {
        entityName.value$.next(typed);
        TestBed.inject(FakeDataverse).answer();
      }
      expect(old.errors()['entity']).toBeUndefined();
      expect(old.errors()['entity/link-entity']).toContainEqual(couldNotCheck);
      const oldRequests = old.takeRequests();

      TestBed.resetTestingModule();
      const current = NewDriver.start({ server: { entities: 'fail' } });
      current.load(xml);
      current.apply({ server: {} });
      for (const typed of ['accoun', 'account']) {
        current.edit(tree => setAttributes(tree, indexOf(tree).main!.id, { name: typed }));
      }
      expect(current.outcome()).toEqual({ errors: [], executeErrors: [], checking: [], canExecute: true });
      // The link-entity is valid on the new side, so its join columns are needed too
      expect(extraRequests(oldRequests, current.takeRequests())).toEqual(['joinColumns:contact']);
    });
  });
});
