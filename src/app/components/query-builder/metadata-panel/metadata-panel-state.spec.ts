import { ColumnDetails, toColumnDetails, toTableDetails } from '../services/entity-services/metadata-details.service';
import { Load, PanelState, blockedState, columnState, tableState } from './metadata-panel-state';
import { MetadataTarget } from './metadata-target';

const target = (kind: MetadataTarget['kind'], table: string | null, column: string | null = null): MetadataTarget =>
  ({ nodeId: 'n', kind, table, column });

const connected = { hasEnvironment: true, signInNeeded: false };
const loading: Load<never> = { status: 'loading' };
const missing: Load<never> = { status: 'missing' };
const failed: Load<never> = { status: 'failed' };
const ready = <T>(value: T): Load<T> => ({ status: 'ready', value });

const text = (state: PanelState): string => state.kind === 'content' ? '' : state.text;

describe('blockedState', () => {
  it('asks for a table first, then for a column', () => {
    const offline = { hasEnvironment: false, signInNeeded: true };

    expect(text(blockedState(target('column', null), offline)!)).toBe('Choose a table in the form to see its metadata.');
    expect(text(blockedState(target('column', 'account'), offline)!)).toBe('Choose a column in the form to see its metadata.');
  });

  it('then asks for an environment, then for a sign-in', () => {
    const noEnvironment = blockedState(target('table', 'account'), { hasEnvironment: false, signInNeeded: true });
    const signIn = blockedState(target('table', 'account'), { hasEnvironment: true, signInNeeded: true });

    expect(text(noEnvironment!)).toBe('Connect to an environment to see the metadata.');
    expect(signIn).toMatchObject({ text: 'Sign in to see the metadata.', action: 'sign-in', subject: { name: 'account' } });
  });

  it('lets a chosen target load', () => {
    expect(blockedState(target('table', 'account'), connected)).toBeNull();
    expect(blockedState(target('column', 'account', 'name'), connected)).toBeNull();
  });
});

const table = toTableDetails({ LogicalName: 'account' });
const column: ColumnDetails = toColumnDetails({ LogicalName: 'industrycode', AttributeType: 'Picklist' });
const noLinks = { OneToManyRelationships: [], ManyToOneRelationships: [], ManyToManyRelationships: [] };

describe('tableState', () => {
  const subject = { kind: 'table' as const, name: 'account', table: 'account' };

  it('loads, is missing or fails with the table', () => {
    expect(tableState(subject, loading, loading)).toMatchObject({ kind: 'loading', text: 'Loading the table…' });
    expect(tableState(subject, missing, missing)).toMatchObject({ text: 'Table account not found in this environment.' });
    expect(tableState(subject, failed, ready(noLinks))).toMatchObject({ text: 'Could not load the table account.', action: 'retry' });
  });

  it('shows the properties while the relationships load', () => {
    const state = tableState(subject, ready(table), loading) as Extract<PanelState, { kind: 'content' }>;

    expect(state.rows.length).toBeGreaterThan(0);
    expect(state.sections.map(section => `${section.title} ${section.status}`))
      .toEqual(['One to many loading', 'Many to one loading', 'Many to many loading']);
  });

  it('puts one error in place of the relationships that failed', () => {
    const state = tableState(subject, ready(table), failed) as Extract<PanelState, { kind: 'content' }>;

    expect(state.sections).toEqual([expect.objectContaining({ status: 'failed', error: 'Could not load the relationships of account.' })]);
  });
});

describe('columnState', () => {
  const subject = { kind: 'column' as const, name: 'industrycode', table: 'account' };

  it('tells a wrong column from a wrong table', () => {
    expect(columnState(subject, missing, ready(table), null)).toMatchObject({ text: 'Column industrycode not found in account.' });
    expect(columnState(subject, missing, missing, null)).toMatchObject({ text: 'Table account not found in this environment.' });
    expect(columnState(subject, missing, loading, null)).toMatchObject({ kind: 'loading' });
    expect(columnState(subject, missing, failed, null)).toMatchObject({ action: 'retry' });
  });

  it('says that the column could not be loaded for every other failure', () => {
    expect(columnState(subject, failed, null, null)).toMatchObject({ text: 'Could not load the column industrycode.', action: 'retry' });
  });

  it('adds the choices and the target tables as sections of their own', () => {
    const withTargets = { ...column, targets: ['contact'] };
    const state = columnState(subject, ready(withTargets), null, failed) as Extract<PanelState, { kind: 'content' }>;

    expect(state.sections.map(section => `${section.title} ${section.status}`)).toEqual(['Choices failed', 'Target tables ready']);
    expect(state.sections[0].error).toBe('Could not load the choices of industrycode.');
  });
});
