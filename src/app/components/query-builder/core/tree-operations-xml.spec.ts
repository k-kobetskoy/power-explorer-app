/** What the changes of a tree do to the FetchXML of one query that has a node or a comment in every place. */
import { BuilderState, Command } from './command';
import { IdSource, ModelNode, createNode } from './model-node';
import { parse } from './parse';
import { render } from './render';
import { addNode } from './structure-commands';
import { indexOf } from './tree-index';
import { duplicate, insert, move, remove, setDisabled, wrap } from './tree-operations';

const element = (open: string, ...children: string[]): string => children.length
  ? [`<${open}>`, ...children.join('\n').split('\n').map(line => `  ${line}`), `</${open.split(' ')[0]}>`].join('\n')
  : `<${open} />`;

const query = (...children: string[]) => element('fetch', element('entity name="account"', ...children));
const contact = (...children: string[]) => element('link-entity name="contact" from="contactid" to="primarycontactid" alias="c"', ...children);
const lead = (...children: string[]) =>
  element('link-entity name="lead" from="parentaccountid" to="accountid" link-type="any"', ...children);
const pair = (child: string) => element('link-entity name="pair" intersect="true"', child);
const filter = (...children: string[]) => element('filter', ...children);
const inCondition = (...values: string[]) => element('condition attribute="name" operator="in"', ...values);

const ALL = '<all-attributes />';
const FULLNAME = '<attribute name="fullname" />';
const LASTNAME_OFF = '<!-- off: <attribute name="lastname" /> -->';
const TASK = element('link-entity name="task" from="regardingobjectid" to="contactid"', '<order attribute="subject" />');
const A = '<value>a</value>';
const EMPTY = '<value />';
const COMMENTED = '<value><!-- only a comment --></value>';
const TAILED = '<value>b<!-- after the text --></value>';
const IN = inCondition(A, EMPTY, COMMENTED, TAILED);
const NULL = '<condition attribute="name" operator="null" />';
const LEAD = lead(filter('<condition attribute="subject" operator="null" />'));
const CONTACT = contact(FULLNAME, LASTNAME_OFF, TASK);
const FILTER = filter(IN, NULL, LEAD);
const NESTED = query(ALL, CONTACT, FILTER);

const idSource = (prefix: string): IdSource => {
  let last = 0;
  return () => `${prefix}-${++last}`;
};

function treeOf(text: string): ModelNode {
  const result = parse(text, { newId: idSource('parsed') });
  if ('errors' in result) throw new Error(result.errors.map(error => error.message).join('\n'));
  return result.tree;
}

/** `entity/filter/condition[1]`: the second condition of the filter of the entity. */
function idAt(tree: ModelNode, path: string): string {
  return path.split('/').reduce((node, step) => {
    const [, tag, index = '0'] = /^([a-z-]+)(?:\[(\d+)\])?$/.exec(step)!;
    const child = node.children.filter(one => one.tag === tag)[Number(index)];
    if (!child) throw new Error(`There is no '${path}' in the query`);
    return child;
  }, tree).id;
}

const textOf = (tree: ModelNode): string => render(tree).text;

function changed(change: (tree: ModelNode, id: (path: string) => string) => ModelNode, text = NESTED): string {
  const tree = treeOf(text);
  return textOf(change(tree, path => idAt(tree, path)));
}

describe('Tree operations on the FetchXML', () => {
  const IN_PATH = 'entity/filter/condition';
  const LEAD_PATH = 'entity/filter/link-entity';

  it('starts from a query that is written as the renderer writes it', () => {
    expect(textOf(treeOf(NESTED))).toBe(NESTED);
  });

  describe('remove', () => {
    const removed = (...paths: string[]) => changed((tree, id) => remove(tree, paths.map(id)));

    it('takes a condition with its values and their comments', () => {
      expect(removed(IN_PATH)).toBe(query(ALL, CONTACT, filter(NULL, LEAD)));
    });

    it('takes a link with everything under it, the turned-off node too', () => {
      expect(removed('entity/link-entity')).toBe(query(ALL, FILTER));
    });

    it('takes a link from under a filter', () => {
      expect(removed(LEAD_PATH)).toBe(query(ALL, CONTACT, filter(IN, NULL)));
    });

    it('takes several values at once', () => {
      expect(removed(`${IN_PATH}/value[1]`, `${IN_PATH}/value[2]`)).toBe(query(ALL, CONTACT, filter(inCondition(A, TAILED), NULL, LEAD)));
    });

    it('closes the tag of a parent that lost its only child', () => {
      expect(removed(`${LEAD_PATH}/filter/condition`)).toBe(query(ALL, CONTACT, filter(IN, NULL, lead(filter()))));
    });

    it('takes the comments of a node and of its subtree, and keeps those around it (PER-123)', () => {
      const commented = query(
        '<!-- kept -->',
        '<attribute name="name" />',
        '<!-- filter -->',
        element('filter', '<!-- condition -->', NULL) + ' <!-- after filter -->',
        '<!-- in entity -->');

      expect(changed((tree, id) => remove(tree, [id('entity/filter')]), commented))
        .toBe(query('<!-- kept -->', '<attribute name="name" />', '<!-- in entity -->'));
    });

    it('keeps a parent open for its comment when the last child is removed (PER-123)', () => {
      expect(changed((tree, id) => remove(tree, [id('entity/attribute')]), query('<attribute name="name" />', '<!-- note -->')))
        .toBe(query('<!-- note -->'));
    });
  });

  describe('move', () => {
    const moved = (path: string, offset: -1 | 1) => changed((tree, id) => move(tree, id(path), offset));

    it('swaps two conditions, with the values of one', () => {
      expect(moved(`${IN_PATH}[1]`, -1)).toBe(query(ALL, CONTACT, filter(NULL, IN, LEAD)));
    });

    it('swaps two values with their comments', () => {
      expect(moved(`${IN_PATH}/value[3]`, -1)).toBe(query(ALL, CONTACT, filter(inCondition(A, EMPTY, TAILED, COMMENTED), NULL, LEAD)));
    });

    it('moves a turned-off node among the nodes of its type', () => {
      expect(moved('entity/link-entity/attribute[1]', -1)).toBe(query(ALL, contact(LASTNAME_OFF, FULLNAME, TASK), FILTER));
    });

    it('does not move a node past a node of another type', () => {
      expect(moved(`${IN_PATH}[1]`, 1)).toBe(NESTED);
      expect(moved('entity/link-entity', 1)).toBe(NESTED);
    });
  });

  describe('duplicate', () => {
    const duplicated = (path: string) => changed((tree, id) => duplicate(tree, id(path), idSource('copy')));

    it('copies a condition with its values and their comments', () => {
      expect(duplicated(IN_PATH)).toBe(query(ALL, CONTACT, filter(IN, IN, NULL, LEAD)));
    });

    it('copies a link with the links and the turned-off node under it', () => {
      expect(duplicated('entity/link-entity')).toBe(query(ALL, CONTACT, CONTACT, FILTER));
    });

    it('copies a link under a filter', () => {
      expect(duplicated(LEAD_PATH)).toBe(query(ALL, CONTACT, filter(IN, NULL, LEAD, LEAD)));
    });

    it('copies a turned-off node as turned off', () => {
      expect(duplicated('entity/link-entity/attribute[1]'))
        .toBe(query(ALL, contact(FULLNAME, LASTNAME_OFF, LASTNAME_OFF, TASK), FILTER));
    });

    it('copies a filter with a link in it', () => {
      expect(duplicated('entity/filter')).toBe(query(ALL, CONTACT, FILTER, FILTER));
    });
  });

  describe('setDisabled', () => {
    const turnedOff = (path: string) => changed((tree, id) => setDisabled(tree, id(path), true));

    it('writes a filter with comments in its values as one comment', () => {
      expect(turnedOff('entity/filter')).toBe(query(ALL, CONTACT, [
        '<!-- off:',
        '  <filter>',
        '    <condition attribute="name" operator="in">',
        '      <value>a</value>',
        '      <value />',
        '      <value><!-&#45; only a comment -&#45;></value>',
        '      <value>b<!-&#45; after the text -&#45;></value>',
        '    </condition>',
        '    <condition attribute="name" operator="null" />',
        '    <link-entity name="lead" from="parentaccountid" to="accountid" link-type="any">',
        '      <filter>',
        '        <condition attribute="subject" operator="null" />',
        '      </filter>',
        '    </link-entity>',
        '  </filter>',
        '-->',
      ].join('\n')));
    });

    it('writes a link that already has a turned-off node in it', () => {
      expect(turnedOff('entity/link-entity')).toBe(query(ALL, [
        '<!-- off:',
        '  <link-entity name="contact" from="contactid" to="primarycontactid" alias="c">',
        '    <attribute name="fullname" />',
        '    <!-&#45; off: <attribute name="lastname" /> -&#45;>',
        '    <link-entity name="task" from="regardingobjectid" to="contactid">',
        '      <order attribute="subject" />',
        '    </link-entity>',
        '  </link-entity>',
        '-->',
      ].join('\n'), FILTER));
    });

    it('turns off a link under a filter', () => {
      expect(turnedOff(LEAD_PATH)).toBe(query(ALL, CONTACT, filter(IN, NULL, [
        '<!-- off:',
        '  <link-entity name="lead" from="parentaccountid" to="accountid" link-type="any">',
        '    <filter>',
        '      <condition attribute="subject" operator="null" />',
        '    </filter>',
        '  </link-entity>',
        '-->',
      ].join('\n'))));
    });

    it('turns a node on again', () => {
      expect(changed((tree, id) => setDisabled(tree, id('entity/link-entity/attribute[1]'), false)))
        .toBe(query(ALL, contact(FULLNAME, '<attribute name="lastname" />', TASK), FILTER));
      for (const path of ['entity/filter', 'entity/link-entity', LEAD_PATH]) {
        expect(changed((tree, id) => setDisabled(setDisabled(tree, id(path), true), id(path), false))).toBe(NESTED);
      }
    });
  });

  describe('insert', () => {
    const newId = idSource('added');

    function run(tree: ModelNode, ...commands: Command[]): BuilderState {
      const state: BuilderState = { tree, selectedId: tree.id, collapsedIds: new Set(), epoch: 0 };
      return commands.reduce((current, command) => command(current, newId).state, state);
    }

    const everyChild = ['all-attributes', 'order', 'attribute', 'filter', 'link-entity'] as const;
    const added = (path: string, ...tags: Parameters<typeof addNode>[1][]) => {
      const tree = treeOf(NESTED);
      const parent = idAt(tree, path);
      return textOf(run(tree, ...tags.map(tag => addNode(parent, tag))).tree);
    };
    const newFilter = filter('<condition operator="eq" />');

    it('puts every kind of child of an entity after the last one that does not sort below it', () => {
      expect(added('entity', ...everyChild)).toBe(query(
        ALL, ALL, '<order />', '<attribute />', CONTACT, '<link-entity />', FILTER, newFilter));
    });

    it('does the same under a link-entity, after a turned-off node', () => {
      expect(added('entity/link-entity', ...everyChild)).toBe(query(
        ALL,
        contact(ALL, '<order />', FULLNAME, LASTNAME_OFF, '<attribute />', TASK, '<link-entity />', newFilter),
        FILTER));
    });

    it('puts a condition added to a filter before its links and its nested filter', () => {
      expect(added('entity/filter', 'filter', 'condition', 'link-entity')).toBe(query(
        ALL, CONTACT, filter(IN, NULL, '<condition operator="eq" />', LEAD, '<link-entity link-type="any" />', newFilter)));
    });

    it('selects the condition a new nested filter comes with (PER-140)', () => {
      const tree = treeOf(NESTED);
      const parent = idAt(tree, 'entity/filter');

      const state = run(tree, addNode(parent, 'filter'));

      expect(textOf(state.tree)).toBe(query(ALL, CONTACT, filter(IN, NULL, LEAD, newFilter)));
      expect(state.selectedId).toBe(idAt(state.tree, 'entity/filter/filter/condition'));
    });

    it('puts a new node under a link of a filter', () => {
      expect(added(LEAD_PATH, 'all-attributes')).toBe(query(
        ALL, CONTACT, filter(IN, NULL, lead(ALL, filter('<condition attribute="subject" operator="null" />')))));
    });

    it('puts a new value after the values of a condition, also of one without any', () => {
      const value = createNode('value', 'value', { attributes: [{ name: 'valuenodeinnertext', value: 'z' }] });
      const withValue = (path: string) => changed((tree, id) => insert(tree, id(path), value));

      expect(withValue(IN_PATH)).toBe(query(
        ALL, CONTACT, filter(inCondition(A, EMPTY, COMMENTED, TAILED, '<value>z</value>'), NULL, LEAD)));
      expect(withValue(`${IN_PATH}[1]`)).toBe(query(
        ALL, CONTACT, filter(IN, element('condition attribute="name" operator="null"', '<value>z</value>'), LEAD)));
    });
  });

  describe('wrap', () => {
    const wrapped = (path: string) => changed((tree, id) => wrap(tree, id(path), createNode('pair', 'link-entity', {
      attributes: [{ name: 'name', value: 'pair' }, { name: 'intersect', value: 'true' }]
    })));

    it('puts a link above a link of the entity, with all that is under it', () => {
      expect(wrapped('entity/link-entity')).toBe(query(ALL, pair(CONTACT), FILTER));
    });

    it('puts a link above a link of a link', () => {
      expect(wrapped('entity/link-entity/link-entity')).toBe(query(ALL, contact(FULLNAME, LASTNAME_OFF, pair(TASK)), FILTER));
    });

    it('takes the place of a link under a filter', () => {
      expect(wrapped(LEAD_PATH)).toBe(query(ALL, CONTACT, filter(IN, NULL, pair(LEAD))));
    });
  });
});
