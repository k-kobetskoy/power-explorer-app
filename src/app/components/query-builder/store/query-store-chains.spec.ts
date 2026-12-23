/** Random chains of commands, writes into the old tree, Undo, Redo and Parse: both sides hold the same after each step. */
import { TestBed, fakeAsync } from '@angular/core/testing';
import { Command } from '../core/command';
import { addValues } from '../core/condition-commands';
import { setAttribute } from '../core/field-commands';
import { ModelNode } from '../core/model-node';
import { addNode, duplicateNode, moveNode, removeNode, setDisabled } from '../core/structure-commands';
import { indexOf } from '../core/tree-index';
import { collapseAll, expandAll, select, toggleExpanded } from '../core/view-commands';
import { IAttributeData } from '../models/constants/attribute-data';
import { NODE_TYPES } from '../models/node-types';
import { QueryNode } from '../models/query-node';
import { CommandDriver } from '../parity/command-driver';
import { NodeTreeService } from '../services/node-tree.service';

const STEPS = 120;
const SEEDS = [1, 2, 3, 4, 5, 6];

const QUERIES = [
  '<fetch top="50"><entity name="account"><attribute name="name" /><filter><condition attribute="name" operator="in">'
  + '<value>a</value></condition></filter></entity></fetch>',
  '<fetch><entity name="account"><link-entity name="contact" from="contactid" to="primarycontactid"><attribute name="fullname" />'
  + '</link-entity><order attribute="name" /></entity></fetch>',
];

const ALIAS = { EditorName: 'alias' } as IAttributeData;

/** mulberry32: the same seed gives the same chain. */
function randomOf(seed: number): () => number {
  let state = seed;
  return () => {
    state = state + 0x6D2B79F5 | 0;
    let mixed = Math.imul(state ^ state >>> 15, 1 | state);
    mixed = mixed + Math.imul(mixed ^ mixed >>> 7, 61 | mixed) ^ mixed;
    return ((mixed ^ mixed >>> 14) >>> 0) / 4294967296;
  };
}

function step(driver: CommandDriver, next: () => number): string {
  const { store } = driver;
  const nodeTree = TestBed.inject(NodeTreeService);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)];

  const { nodes } = indexOf(store.state.tree);
  // Fetch and Entity are not removed, copied or moved by the user
  const movable = nodes.filter(node => node.tag !== 'fetch' && node.tag !== 'entity');
  const parents = nodes.filter(node => node.tag !== 'fetch' && NODE_TYPES[node.tag].children.length);
  const conditions = nodes.filter(node => node.tag === 'condition');

  const oldNodes = [...nodeTree.getNodeTree().value];
  const oldNode = (model: ModelNode): QueryNode => oldNodes.find(node => node.id === model.id)!;

  const command = (name: string, build: () => Command): [string, () => void] => [name, () => store.dispatch(build())];
  const choices: [string, () => void][] = [
    command('set alias', () => setAttribute(pick(nodes).id, 'alias', pick(['a', 'b', '']))),
    command('select', () => select(pick(nodes).id)),
    command('toggle', () => toggleExpanded(pick(nodes).id)),
    command('collapse all', () => collapseAll()),
    command('expand all', () => expandAll()),
    ['direct alias', () => oldNode(pick(nodes)).setAttribute(ALIAS, pick(['c', 'd', '']))],
    ['direct select', () => nodeTree.selectedNode$ = oldNode(pick(nodes))],
    ['direct toggle', () => {
      nodeTree.toggleNode(oldNode(pick(nodes)));
      // Nothing reports it: any command reads the old tree again
      store.dispatch(state => ({ state }));
    }],
    ['undo', () => store.undo()],
    ['redo', () => store.redo()],
    ['parse', () => driver.load(pick(QUERIES))],
  ];

  if (parents.length) {
    const childOf = (parent: ModelNode) => pick(NODE_TYPES[parent.tag].children);
    choices.push(
      command('add', () => {
        const parent = pick(parents);
        return addNode(parent.id, childOf(parent));
      }),
      ['direct add', () => {
        const parent = pick(parents);
        nodeTree.addNode(NODE_TYPES[childOf(parent)].label, oldNode(parent));
      }],
    );
  }
  if (movable.length) {
    choices.push(
      command('remove', () => removeNode(pick(movable).id, { select: pick(['previous', 'next'] as const) })),
      command('duplicate', () => duplicateNode(pick(movable).id)),
      command('move', () => moveNode(pick(movable).id, pick([-1, 1] as const))),
      command('turn off or on', () => setDisabled(pick(movable).id, next() < 0.5)),
      ['direct remove', () => nodeTree.removeNode(oldNode(pick(movable)))],
    );
  }
  if (conditions.length) {
    choices.push(command('add values', () => addValues(pick(conditions).id, ['x', 'y'])));
  }

  const [name, run] = pick(choices);
  // The history counts a change soon after Undo only when the user did something
  document.dispatchEvent(new PointerEvent('pointerdown'));
  run();
  driver.settle();
  return name;
}

describe('QueryStore: random chains', () => {
  for (const seed of SEEDS) {
    it(`holds what the old tree holds after each step of chain ${seed}`, fakeAsync(() => {
      const driver = CommandDriver.start();
      driver.load(QUERIES[seed % QUERIES.length]);
      const next = randomOf(seed);
      const done: string[] = [];

      for (let index = 0; index < STEPS; index++) {
        done.push(step(driver, next));
        try {
          driver.expectSameTrees();
        } catch (error) {
          throw new Error(`Seed ${seed}, after ${done.join(', ')}: ${(error as Error).message}`);
        }
      }
      driver.destroy();
    }), 120_000);
  }
});
