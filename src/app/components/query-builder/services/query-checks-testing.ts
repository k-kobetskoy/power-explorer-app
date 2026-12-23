/** Reads the verdicts of the query in specs. */
import { TestBed } from '@angular/core/testing';
import { NodeError } from '../models/node-errors';
import { QueryNode } from '../models/query-node';
import { NodeChecks, QueryChecks, QueryChecksService, nodeErrorOf } from './query-checks.service';

/** The checks of the query as it is now: reads a change that still waits for its microtask. */
export function currentChecks(): QueryChecks {
  const checks = TestBed.inject(QueryChecksService).current();
  if (!checks) throw new Error('The query has no checks yet');
  return checks;
}

function checksOfNode(node: QueryNode): NodeChecks {
  const checks = currentChecks().byNode.get(node.id);
  if (!checks) throw new Error(`The node '${node.nodeName}' is not checked`);
  return checks;
}

export function errorsOfNode(node: QueryNode): readonly string[] {
  return checksOfNode(node).errors;
}

export function errorDetailsOfNode(node: QueryNode): NodeError[] {
  return checksOfNode(node).problems.map(nodeErrorOf);
}
