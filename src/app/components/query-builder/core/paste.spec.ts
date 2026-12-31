/** Where the text of the clipboard goes, what it refuses, and that a copied node comes back as it was (PER-355). */
import { BuilderState } from './command';
import { IdSource, ModelNode } from './model-node';
import { parse } from './parse';
import { nodesOf, pastePlace, readClipping } from './paste';
import { render } from './render';
import { pasteNodes } from './structure-commands';

const idSource = (prefix: string): IdSource => {
  let last = 0;
  return () => `${prefix}-${++last}`;
};

function treeOf(text: string): ModelNode {
  const result = parse(text, { newId: idSource('parsed') });
  if ('errors' in result) throw new Error(result.errors.map(error => error.message).join('\n'));
  return result.tree;
}

/** `entity/filter/condition[1]`: the second condition of the filter of the entity. The empty path is the fetch. */
function nodeAt(tree: ModelNode, path: string): ModelNode {
  return path.split('/').filter(Boolean).reduce((node, step) => {
    const [, tag, index = '0'] = /^([a-z-]+)(?:\[(\d+)\])?$/.exec(step)!;
    const child = node.children.filter(one => one.tag === tag)[Number(index)];
    if (!child) throw new Error(`There is no '${path}' in the query`);
    return child;
  }, tree);
}

const QUERY = `<fetch>
  <entity name="account">
    <all-attributes />
    <attribute name="name" />
    <order attribute="name" />
    <link-entity name="contact" from="contactid" to="primarycontactid" alias="c">
      <attribute name="fullname" />
    </link-entity>
    <filter>
      <condition attribute="statecode" operator="eq" value="0" />
      <condition attribute="name" operator="in">
        <value>a</value>
        <value>b</value>
      </condition>
    </filter>
  </entity>
</fetch>`;

function stateOf(text = QUERY, selected = 'entity'): BuilderState {
  const tree = treeOf(text);
  return { tree, selectedId: nodeAt(tree, selected).id, collapsedIds: new Set(), epoch: 0 };
}

/** The query after the text was pasted on the node at the path, or the refusal. */
function paste(clipboard: string, path: string, query = QUERY): string | { refusal: string } {
  const state = stateOf(query, path);
  const clipping = readClipping(clipboard);
  if ('refusal' in clipping) return clipping;

  const place = pastePlace(state.tree, state.selectedId, nodesOf(clipping.elements));
  if ('refusal' in place) return place;

  return render(pasteNodes(state.selectedId, clipping.elements)(state, idSource('new')).state.tree).text;
}

/** The tags of the children of the node at the path, after the paste. */
function childrenAfter(clipboard: string, target: string, parent: string, query = QUERY): string[] {
  const text = paste(clipboard, target, query);
  if (typeof text !== 'string') throw new Error(text.refusal);

  return nodeAt(treeOf(text), parent).children.map(child => render(child).text.split('\n')[0].trim());
}

const ATTRIBUTE = '<attribute name="revenue" />';
const CONDITION = '<condition attribute="revenue" operator="not-null" />';
const FILTER = `<filter type="or">\n  ${CONDITION}\n</filter>`;

describe('Paste: the place (PER-355)', () => {
  it('goes inside the selected node when it may be there, after the nodes of its type', () => {
    expect(childrenAfter(ATTRIBUTE, 'entity', 'entity')).toEqual([
      '<all-attributes />', '<order attribute="name" />', '<attribute name="name" />', ATTRIBUTE,
      '<link-entity name="contact" from="contactid" to="primarycontactid" alias="c">', '<filter>'
    ]);
    expect(childrenAfter(CONDITION, 'entity/filter', 'entity/filter').at(-1)).toBe(CONDITION);
    expect(childrenAfter(ATTRIBUTE, 'entity/link-entity', 'entity/link-entity')).toEqual(['<attribute name="fullname" />', ATTRIBUTE]);
    expect(childrenAfter('<value>c</value>', 'entity/filter/condition[1]', 'entity/filter/condition[1]'))
      .toEqual(['<value>a</value>', '<value>b</value>', '<value>c</value>']);
  });

  it('goes next to the selected node when it may not be inside, right after it when of its type', () => {
    expect(childrenAfter(CONDITION, 'entity/filter/condition', 'entity/filter')).toEqual([
      '<condition attribute="statecode" operator="eq" value="0" />', CONDITION, '<condition attribute="name" operator="in">'
    ]);
    expect(childrenAfter('<value>c</value>', 'entity/filter/condition[1]/value', 'entity/filter/condition[1]'))
      .toEqual(['<value>a</value>', '<value>c</value>', '<value>b</value>']);
    expect(childrenAfter(ATTRIBUTE, 'entity/order', 'entity').slice(2, 4)).toEqual(['<attribute name="name" />', ATTRIBUTE]);
    expect(childrenAfter(ATTRIBUTE, 'entity/all-attributes', 'entity').slice(2, 4)).toEqual(['<attribute name="name" />', ATTRIBUTE]);
  });

  it('puts several elements in one go, in their order, and selects the last', () => {
    const state = stateOf(QUERY, 'entity/attribute');
    const clipping = readClipping('<attribute name="a" />\n<attribute name="b" />');
    if ('refusal' in clipping) throw new Error(clipping.refusal);

    const next = pasteNodes(state.selectedId, clipping.elements)(state, idSource('new')).state;
    const names = nodeAt(next.tree, 'entity').children.filter(child => child.tag === 'attribute').map(child => child.attributes[0].value);

    expect(names).toEqual(['name', 'a', 'b']);
    expect(next.selectedId).toBe(nodeAt(next.tree, 'entity/attribute[2]').id);
  });

  it('opens a closed parent', () => {
    const open = stateOf(QUERY, 'entity/filter');
    const state = { ...open, collapsedIds: new Set([open.selectedId]) };
    const clipping = readClipping(CONDITION);
    if ('refusal' in clipping) throw new Error(clipping.refusal);

    expect(pasteNodes(state.selectedId, clipping.elements)(state, idSource('new')).state.collapsedIds.size).toBe(0);
  });

  it('puts a copy of the selected node next to it, not into it', () => {
    const filter = render(nodeAt(treeOf(QUERY), 'entity/filter')).text;
    const link = render(nodeAt(treeOf(QUERY), 'entity/link-entity')).text;

    expect(childrenAfter(filter, 'entity/filter', 'entity').filter(child => child === '<filter>')).toHaveLength(2);
    expect(childrenAfter(link, 'entity/link-entity', 'entity').filter(child => child.startsWith('<link-entity'))).toHaveLength(2);
    // Another filter goes inside
    expect(childrenAfter(FILTER, 'entity/filter', 'entity/filter').at(-1)).toBe('<filter type="or">');
  });

  it('changes nothing when the target is gone', () => {
    const state = stateOf();
    const clipping = readClipping(ATTRIBUTE);
    if ('refusal' in clipping) throw new Error(clipping.refusal);

    expect(pasteNodes('gone', clipping.elements)(state, idSource('new')).state).toBe(state);
  });
});

describe('Paste: refusals (PER-355)', () => {
  const refusal = (clipboard: string, path: string, query = QUERY): string => (paste(clipboard, path, query) as { refusal: string }).refusal;

  it('names the parents of a node that may not be there', () => {
    expect(refusal(CONDITION, 'entity')).toBe('<condition> can only go inside <filter>.');
    expect(refusal(FILTER, '')).toBe('<filter> can only go inside <entity>, <link-entity> or <filter>.');
    expect(refusal('<value>1</value>', 'entity/attribute')).toBe('<value> can only go inside <condition>.');
    expect(refusal(ATTRIBUTE, 'entity/filter/condition')).toBe('<attribute> can only go inside <entity> or <link-entity>.');
  });

  it('pastes nothing when one of the elements may not be there', () => {
    expect(refusal(`${ATTRIBUTE}\n${CONDITION}`, 'entity')).toBe('<condition> can only go inside <filter>.');
    // Each of them fits somewhere, but not both in one place
    expect(refusal(`${CONDITION}\n${ATTRIBUTE}`, 'entity/filter')).toBe('<attribute> can only go inside <entity> or <link-entity>.');
  });

  it('refuses a second entity', () => {
    for (const path of ['', 'entity', 'entity/attribute']) {
      expect(refusal('<entity name="contact" />', path)).toBe('The query already has an <entity>.');
    }
    expect(childrenAfter('<entity name="contact" />', '', '', '<fetch />')).toEqual(['<entity name="contact" />']);
  });

  it('sends a whole query to the editor', () => {
    const whole = 'The clipboard has a whole query. Paste it in the XML editor.';

    expect(refusal(QUERY, 'entity')).toBe(whole);
    expect(refusal('<?xml version="1.0"?>\n<fetch><entity name="account">', 'entity')).toBe(whole);
  });

  it('tells apart no text, no FetchXML and FetchXML with an error', () => {
    for (const text of ['', ' \r\n ']) expect(refusal(text, 'entity')).toBe('There is no text in the clipboard.');
    for (const text of ['hello', 'a < b', '{"a": 1}', '<!-- a comment -->']) expect(refusal(text, 'entity')).toBe('The clipboard has no FetchXML.');

    expect(refusal('<attribute name="a" />\r\n<attribute nam="b" />', 'entity')).toBe('Line 2: unknown attribute nam on <attribute>.');
    expect(refusal('<filter>\n  <attribute name="a" />\n</filter>', 'entity')).toBe('Line 2: <attribute> is not allowed inside <filter>.');
    expect(refusal('\n<filter>\n  <filter />', 'entity')).toBe('Line 2: <filter> is not closed.');
    expect(refusal('<html><body/></html>', 'entity')).toContain('Line 1: unknown tag <html>.');
  });

  it('keeps an unknown attribute when the check is turned off', () => {
    const clipping = readClipping('<attribute name="a" extra="1" />', { unknownAttributes: 'warning' });
    if ('refusal' in clipping) throw new Error(clipping.refusal);

    expect(render(nodesOf(clipping.elements)[0]).text).toBe('<attribute name="a" extra="1" />');
    expect(clipping.warnings('entity')).toEqual([]);
  });

  it('warns about the text it drops', () => {
    const clipping = readClipping('<?xml version="1.0"?>\nhello\n<attribute name="a">bye</attribute>');
    if ('refusal' in clipping) throw new Error(clipping.refusal);

    expect(clipping.warnings('entity')).toEqual([
      'The XML declaration "<?xml version="1.0"?>" is removed: only comments are kept.',
      '"hello" inside <entity> is ignored: only <value> can hold text.',
      '"bye" inside <attribute> is ignored: only <value> can hold text.'
    ]);
  });
});

describe('Paste: a copied node comes back as it was (PER-355)', () => {
  const FULL = `<fetch>
  <entity name="account">
    <!-- before the columns -->
    <attribute name="name" /> <!-- after the name -->
    <!-- off: <attribute name="turnedoff" /> -->
    <link-entity name="contact" from="contactid" to="primarycontactid">
      <!-- inside the link -->
    </link-entity>
    <!-- about the filter -->
    <filter type="or">
      <condition attribute="name" operator="in">
        <value uiname="x">a &amp; b</value>
        <value>line&#10;break</value>
        <value />
        <value><!-- only a comment --></value>
      </condition>
      <!-- off:
        <filter>
          <!-- off: <condition attribute="name" operator="null" /> -&#45;>
          <condition attribute="name" operator="not-null" />
        </filter>
      -->
    </filter> <!-- after the filter -->
  </entity>
</fetch>`;

  const roundTrip = (path: string): [copied: string, pasted: string] => {
    const tree = treeOf(FULL);
    const copied = render(nodeAt(tree, path)).text;
    const clipping = readClipping(copied.replace(/\n/g, '\r\n'));
    if ('refusal' in clipping) throw new Error(`${path}: ${clipping.refusal}`);

    expect(nodesOf(clipping.elements)).toHaveLength(1);
    return [copied, render(nodesOf(clipping.elements)[0]).text];
  };

  for (const path of [
    'entity', 'entity/attribute', 'entity/attribute[1]', 'entity/link-entity', 'entity/filter', 'entity/filter/filter',
    'entity/filter/condition', 'entity/filter/condition/value', 'entity/filter/condition/value[3]'
  ]) {
    it(`for ${path}`, () => {
      const [copied, pasted] = roundTrip(path);

      expect(pasted).toBe(copied);
    });
  }
});
