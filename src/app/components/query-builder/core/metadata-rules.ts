/** What a rule that reads a list says, by the state of that list. */
import { Lookup } from './metadata';
import { Finding } from './rule-context';

export const OK: readonly Finding[] = [];

/** The rule waits for a list: it has nothing to say yet. */
export const CHECKING: readonly Finding[] = [{ message: '', checking: true }];

/**
 * What a rule says when its list could not be loaded. The name rules say that the name could not be checked, the
 * others pass: the name rule of the same column already says it. `aliasCollision` is not here, it only uses the
 * primary key when the entity list is there.
 */
const WHEN_FAILED = {
  entityName: 'couldNotCheck',
  attributeName: 'couldNotCheck',
  nodeColumnName: 'couldNotCheck',
  linkFromAttribute: 'couldNotCheck',
  linkToAttribute: 'couldNotCheck',
  attributeAggregateColumnType: 'pass',
  orderColumnType: 'pass',
  conditionColumnType: 'pass',
  conditionValueFormat: 'pass',
  conditionHierarchyOperator: 'pass',
  conditionColumnComparison: 'pass'
} as const;

export type MetadataRuleId = keyof typeof WHEN_FAILED;

export function judge<T>(rule: MetadataRuleId, lookup: Lookup<T>, loaded: (data: T) => readonly Finding[]): readonly Finding[] {
  switch (lookup.state) {
    case 'none':
      return OK;
    case 'missing':
    case 'loading':
      return CHECKING;
    case 'failed':
      return WHEN_FAILED[rule] === 'pass' ? OK : [{ message: lookup.message, couldNotCheck: true }];
    case 'loaded':
      return loaded(lookup.data);
  }
}
