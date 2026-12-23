import { QueryNode } from './query-node';

/**
 * The nodes that are part of the query, in tree order: the node itself, then what follows it, leaving out every
 * turned-off node together with its whole subtree. Code that describes the query (render, warnings, validation,
 * result columns) walks the tree with this and never needs to look at `disabled` itself.
 */
export function* activeNodes(from: QueryNode | null | undefined): Generator<QueryNode> {
  let skipUnder: number | null = null;

  for (let node = from; node; node = node.next) {
    if (skipUnder !== null) {
      if (node.level > skipUnder) {
        continue;
      }

      skipUnder = null;
    }

    if (node.disabled) {
      skipUnder = node.level;
      continue;
    }

    yield node;
  }
}

/** The active nodes after the node: its subtree and what follows it, as `for (let n = node.next; n; n = n.next)` walks them. */
export function* activeDescendants(from: QueryNode | null | undefined): Generator<QueryNode> {
  for (const node of activeNodes(from)) {
    if (node !== from) {
      yield node;
    }
  }
}
