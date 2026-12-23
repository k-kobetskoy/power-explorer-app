/**
 * The validation of a query as one pure function. It does not replace the validation of the app yet.
 * A caller loads what `needs` lists and runs it again with the new metadata.
 */
import { findAttributeType, NODE_TYPES } from '../models/node-types';
import { couldNotCheckMessage } from '../models/could-not-check';
import { ATTRIBUTE_RULES } from './attribute-rules';
import { isConsequenceError } from './consequence-errors';
import { Metadata, MetadataNeed } from './metadata';
import { ModelAttribute, ModelNode } from './model-node';
import { NODE_RULES } from './node-rules';
import { Finding, RuleContext, ruleContext } from './rule-context';
import { indexOf } from './tree-index';

export interface Problem {
  /** Null for a problem of the query as a whole. */
  readonly nodeId: string | null;
  /** The attribute whose input shows it, or null when no input does. */
  readonly field: string | null;
  readonly message: string;
  readonly kind: 'error' | 'couldNotCheck';
  /** Only follows from another problem: the node is not valid, Execute does not list it. */
  readonly consequence?: true;
  /** A form shows it for a new node only after the user leaves the field. */
  readonly afterLeave?: true;
  /** What to do about a problem that no input shows. */
  readonly remedy?: string;
  /** The node is in a turned-off branch: only its form shows the problem. */
  readonly off?: true;
}

export interface Checking {
  readonly nodeId: string;
  /** The attribute whose input the answer is about, or null when no input is. */
  readonly field: string | null;
  /** The node is in a turned-off branch: the check does not keep the query from running. */
  readonly off?: true;
}

export interface Validation {
  /** The query as a whole first, then the nodes in document order. Of one node: its rules, then those of its attributes. */
  readonly problems: readonly Problem[];
  /** The checks that wait for metadata, one for each node and field. */
  readonly checking: readonly Checking[];
  readonly needs: readonly MetadataNeed[];
}

export function validate(tree: ModelNode, metadata: Metadata): Validation {
  const index = indexOf(tree);
  const nameFindings = new Map<string, readonly Finding[]>();
  const context = ruleContext(tree, metadata, nameFindings);

  // The names of the entities come first: the rules of columns, From and To depend on their verdict
  for (const node of index.nodes) {
    const name = node.attributes.find(attribute => ruleIdsOf(node, attribute).includes('entityName'));
    if (name) {
      nameFindings.set(node.id, run(() => ATTRIBUTE_RULES.entityName(name.value, node, context)));
    }
  }

  const problems: Problem[] = run(() => requiredNodes(tree)).map(finding => problemOf(finding, null, null, false));
  const checking = new Map<string, Checking>();

  for (const node of index.nodes) {
    const off = index.off.has(node.id);
    const report = (findings: readonly Finding[], field: string | null) => {
      for (const finding of findings) {
        const shownBy = finding.field ?? field;
        if (finding.checking) {
          checking.set(JSON.stringify([node.id, shownBy]), { nodeId: node.id, field: shownBy, ...(off && { off: true as const }) });
        } else {
          problems.push(problemOf(finding, node.id, shownBy, off));
        }
      }
    };

    for (const id of NODE_TYPES[node.tag].validators) {
      report(run(() => NODE_RULES[id](node, context)), null);
    }
    for (const attribute of node.attributes) {
      for (const id of ruleIdsOf(node, attribute)) {
        report(id === 'entityName' ? nameFindings.get(node.id)! : runAttributeRule(id, attribute, node, context), attribute.name);
      }
    }
  }

  return { problems, checking: [...checking.values()], needs: context.needs() };
}

function ruleIdsOf(node: ModelNode, attribute: ModelAttribute) {
  return findAttributeType(node.tag, attribute.name)?.validators ?? [];
}

function runAttributeRule(
  id: keyof typeof ATTRIBUTE_RULES, attribute: ModelAttribute, node: ModelNode, context: RuleContext
): readonly Finding[] {
  return run(() => ATTRIBUTE_RULES[id](attribute.value, node, context));
}

/** A rule that fails is not a pass, and it does not stop the other rules. */
function run(rule: () => readonly Finding[]): readonly Finding[] {
  try {
    return rule();
  } catch (error) {
    console.error('Validation rule failed:', error);
    return [{ message: couldNotCheckMessage(error), couldNotCheck: true }];
  }
}

function requiredNodes(tree: ModelNode): readonly Finding[] {
  if (tree.tag !== 'fetch') {
    return [{ message: 'Root node is required' }];
  }
  return tree.children[0]?.tag === 'entity' ? [] : [{ message: 'Entity node is required' }];
}

function problemOf(finding: Finding, nodeId: string | null, field: string | null, off: boolean): Problem {
  return {
    nodeId,
    field,
    message: finding.message,
    kind: finding.couldNotCheck ? 'couldNotCheck' : 'error',
    ...(isConsequenceError(finding.message) && { consequence: true as const }),
    ...(finding.afterLeave && { afterLeave: true as const }),
    ...(finding.remedy && { remedy: finding.remedy }),
    ...(off && { off: true as const })
  };
}
