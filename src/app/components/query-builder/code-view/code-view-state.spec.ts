import { labelOf } from '../core/node-label';
import { Problem } from '../core/validate';
import { CODE_FORMATS, codeFormatOf } from '../code-formats/code-formats';
import { CONTEXT, treeOf } from '../code-formats/code-format-testing';
import { CodeViewInput, codeViewState } from './code-view-state';

const QUERY = '<fetch><entity name="account"><attribute name="name"/>'
  + '<filter><condition attribute="name" operator="eq" value="a"/></filter></entity></fetch>';

function stateOf(input: Partial<Omit<CodeViewInput, 'format'>> & { format?: string } = {}) {
  return codeViewState({
    tree: treeOf(QUERY),
    problems: [],
    context: CONTEXT,
    signInNeeded: false,
    retrying: false,
    labeller: () => labelOf,
    ...input,
    format: codeFormatOf(input.format ?? 'query-expression')
  });
}

const problem = (nodeId: string, more: Partial<Problem> = {}): Problem =>
  ({ nodeId, field: null, message: 'Wrong.', off: false, ...more }) as Problem;

const columns = (lookup: ReturnType<typeof CONTEXT.metadata.columns>) =>
  ({ ...CONTEXT, metadata: { ...CONTEXT.metadata, columns: () => lookup } });

describe('what the code panel shows', () => {
  it('shows the code of every format', () => {
    for (const { id } of CODE_FORMATS) {
      expect(stateOf({ format: id }).kind, id).toMatch(/^(code|sections)$/);
    }
  });

  it('asks for an entity first', () => {
    expect(stateOf({ tree: treeOf('<fetch/>') })).toMatchObject({ kind: 'message', title: 'Choose an entity to see the code.' });
  });

  it('shows no QueryExpression for a query with errors, and names the nodes', () => {
    const tree = treeOf(QUERY);
    const [entity] = tree.children;
    const state = stateOf({ tree, problems: [problem(entity.id), problem(entity.id, { message: 'Also wrong.' })] });

    expect(state).toMatchObject({
      kind: 'message',
      title: 'Fix 2 errors to see the code',
      switchTo: { id: 'fetch-expression', label: 'C# FetchExpression' },
      items: [{ nodeId: entity.id, type: 'Entity', label: 'account', messages: ['Wrong.', 'Also wrong.'] }]
    });
  });

  it('names the nodes of the list as the tree does', () => {
    const tree = treeOf(QUERY);
    const [entity] = tree.children;
    const labeller = () => () => ({ text: 'Account', parts: [] });
    const state = stateOf({ tree, problems: [problem(entity.id)], labeller });

    expect(state).toMatchObject({ kind: 'message', items: [{ nodeId: entity.id, type: 'Entity', label: 'Account' }] });
  });

  it('shows the FetchXML formats with the number of errors', () => {
    const tree = treeOf(QUERY);
    const [entity] = tree.children;

    expect(stateOf({ tree, format: 'javascript', problems: [problem(entity.id)] }))
      .toMatchObject({ kind: 'code', errorCount: 1, firstErrorNodeId: entity.id });
  });

  it('counts no error that is turned off, follows from another one or could not be checked', () => {
    const problems = [
      problem('n2', { off: true }), problem('n2', { consequence: true }), problem('n2', { kind: 'couldNotCheck' })
    ];

    expect(stateOf({ problems })).toMatchObject({ kind: 'code', errorCount: 0 });
  });

  it('says why QueryExpression cannot express a query', () => {
    expect(stateOf({ tree: treeOf('<fetch latematerialize="true"><entity name="account"/></fetch>') }))
      .toMatchObject({
        kind: 'message',
        title: 'QueryExpression cannot express this query',
        switchTo: { id: 'fetch-expression', label: 'C# FetchExpression' }
      });
  });

  it('loads the column types it lacks', () => {
    expect(stateOf({ context: columns({ state: 'missing' }) })).toEqual({
      kind: 'loading',
      title: 'Loading the column types of account…',
      load: [{ kind: 'columns', entityName: 'account' }]
    });
    expect(stateOf({ context: columns({ state: 'loading' }) })).toMatchObject({ kind: 'loading', load: [] });
  });

  it('asks for a sign-in or a connection instead of loading for ever', () => {
    const context = columns({ state: 'loading' });

    expect(stateOf({ context, signInNeeded: true })).toMatchObject({ title: 'Sign in to load the column types.' });
    expect(stateOf({ context: { ...context, environmentUrl: null } }))
      .toMatchObject({ title: 'Connect to an environment to load the column types.' });
  });

  it('offers to try a failed list again', () => {
    expect(stateOf({ context: columns({ state: 'failed', message: 'Could not check: No network.' }) })).toMatchObject({
      title: 'Could not load the column types of account.',
      lines: ['QueryExpression needs them to write the values.', 'No network.'],
      retry: [{ kind: 'columns', entityName: 'account' }]
    });
  });

  it('says that it is loading while a failed list is asked for again', () => {
    const context = columns({ state: 'failed', message: 'Could not check: No network.' });

    expect(stateOf({ context, retrying: true }))
      .toEqual({ kind: 'loading', title: 'Loading the column types of account…', load: [] });
  });
});

describe('the parts of a format with several (PER-351)', () => {
  const sectionsOf = (input: Parameters<typeof stateOf>[0]) => {
    const state = stateOf({ format: 'web-api', ...input });
    return state.kind === 'sections' ? state.blocks : [];
  };

  it('waits for a list in one part and shows the other', () => {
    expect(sectionsOf({ context: columns({ state: 'missing' }) })).toMatchObject([
      {
        title: 'OData URL',
        state: { kind: 'loading', title: 'Loading the columns of account…', load: [{ kind: 'columns', entityName: 'account' }] }
      },
      { title: 'FetchXML URL', state: { kind: 'code' } }
    ]);
  });

  it('says why a list failed in the part that needs it', () => {
    const [odata] = sectionsOf({ context: columns({ state: 'failed', message: 'Could not check: No access.' }) });

    expect(odata).toMatchObject({
      state: {
        kind: 'message',
        title: 'Could not load the columns of account.',
        lines: ['OData needs them to write the values.', 'No access.'],
        retry: [{ kind: 'columns', entityName: 'account' }]
      }
    });
  });

  it('waits for the time zone of the user, and says what it is for', () => {
    const tree = treeOf('<fetch><entity name="account"><filter>'
      + '<condition attribute="createdon" operator="ge" value="2026-03-15T08:30"/></filter></entity></fetch>');
    const zone = (lookup: ReturnType<typeof CONTEXT.metadata.userTimeZone>) =>
      ({ ...CONTEXT, dateZone: 'user' as const, metadata: { ...CONTEXT.metadata, userTimeZone: () => lookup } });

    expect(sectionsOf({ tree, context: zone({ state: 'missing' }) })[0]).toMatchObject({
      state: { kind: 'loading', title: 'Loading your time zone…', load: [{ kind: 'userTimeZone' }] }
    });
    expect(sectionsOf({ tree, context: zone({ state: 'failed', message: 'Could not check: No access.' }) })[0]).toMatchObject({
      state: {
        title: 'Could not load your time zone.',
        lines: ['OData needs it to write the dates.', 'No access.'],
        retry: [{ kind: 'userTimeZone' }]
      }
    });
    expect(stateOf({ tree, format: 'power-automate', context: zone({ state: 'loading' }), signInNeeded: true }))
      .toMatchObject({ title: 'Sign in to load your time zone.' });
  });

  it('names the errors over the OData part only', () => {
    const tree = treeOf(QUERY);
    const [entity] = tree.children;

    expect(sectionsOf({ tree, problems: [problem(entity.id)] })).toMatchObject([
      { state: { kind: 'message', title: 'Fix 1 error to see the OData URL', switchTo: null } },
      { state: { kind: 'code' } }
    ]);
    expect(stateOf({ tree, format: 'power-automate', problems: [problem(entity.id)] }))
      .toMatchObject({ kind: 'message', title: 'Fix 1 error to see the fields' });
  });
});
