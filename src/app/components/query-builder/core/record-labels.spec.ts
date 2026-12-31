import { BuilderState, Command } from './command';
import { clearConditionColumn, setCompareMode, setConditionColumn, setOperator, setPairValue } from './condition-commands';
import { setAttribute } from './field-commands';
import { ModelNode, attributeValue, createNode } from './model-node';
import { indexOf } from './tree-index';

// PER-354: `uiname` and `uitype` name a record, so they must not stay beside another one
describe('Record names of a condition', () => {
  const RECORD = '8c1d2e4f-0000-0000-0000-000000000001';
  const OTHER = '8c1d2e4f-0000-0000-0000-000000000002';
  const LABELS = [{ name: 'uiname', value: 'Dana' }, { name: 'uitype', value: 'contact' }];

  let state: BuilderState;
  let next = 0;

  const run = (command: Command) => state = command(state, () => `n${next++}`).state;
  const nodeOfId = (id: string): ModelNode => indexOf(state.tree).byId.get(id)!;
  const labels = (id: string): (string | undefined)[] => ['uiname', 'uitype'].map(name => attributeValue(nodeOfId(id), name));
  const NONE = [undefined, undefined];
  const KEPT = ['Dana', 'contact'];

  function query(condition: Record<string, string>, values: string[] = []): void {
    const children = values.map((value, index) => createNode(`value${index}`, 'value', {
      attributes: [{ name: 'valuenodeinnertext', value }, ...LABELS]
    }));
    const attributes = [...Object.entries(condition).map(([name, value]) => ({ name, value })), ...LABELS];
    const tree = createNode('fetch', 'fetch', { children: [createNode('condition', 'condition', { attributes, children })] });
    state = { tree, selectedId: 'condition', collapsedIds: new Set(), epoch: 0 };
  }

  const single = () => query({ attribute: 'primarycontactid', operator: 'eq', value: RECORD });
  const list = () => query({ attribute: 'primarycontactid', operator: 'in' }, [RECORD, OTHER]);

  it('go when another id is written', () => {
    single();
    run(setAttribute('condition', 'value', OTHER));
    expect(labels('condition')).toEqual(NONE);
  });

  it('stay when the same id is written in another form', () => {
    single();
    run(setAttribute('condition', 'value', `{${RECORD.toUpperCase()}}`));
    expect(labels('condition')).toEqual(KEPT);
  });

  it('go from one value node only when its id changes', () => {
    list();
    run(setAttribute('value0', 'valuenodeinnertext', OTHER));
    expect(labels('value0')).toEqual(NONE);
    expect(labels('value1')).toEqual(KEPT);
  });

  it('go when a value of a pair is written', () => {
    list();
    run(setPairValue('condition', 1, RECORD));
    expect(labels('value1')).toEqual(NONE);
    expect(labels('value0')).toEqual(KEPT);
  });

  it.each([
    ['the column of the list is set', setConditionColumn('condition', 'ownerid', { reset: false })],
    ['the column is typed', setAttribute('condition', 'attribute', 'ownerid')],
    ['the operator changes', setOperator('condition', 'not-in')]
  ])('go from the condition and its values when %s', (_, command) => {
    list();
    run(command);
    expect(['condition', 'value0', 'value1'].map(labels)).toEqual([NONE, NONE, NONE]);
  });

  it('stay when the column differs in case only', () => {
    single();
    run(setConditionColumn('condition', 'PrimaryContactId', { reset: false }));
    expect(labels('condition')).toEqual(KEPT);
  });

  it('go with the column that is cleared', () => {
    single();
    run(clearConditionColumn('condition'));
    expect(labels('condition')).toEqual(NONE);
  });

  it('go when the condition compares to a column', () => {
    single();
    run(setCompareMode('condition', 'column'));
    expect(labels('condition')).toEqual(NONE);
  });
});
