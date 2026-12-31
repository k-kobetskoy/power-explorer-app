/** What the metadata panel shows. The first state that applies wins, as listed in the functions below. */
import { LinkEntityResponseModel } from 'src/app/models/incoming/link/link-entity-response-model';
import { ColumnDetails, TableDetails } from '../services/entity-services/metadata-details.service';
import { CHOICE_TYPES, Choice, PanelRow, PanelSection, choiceRows, columnRows, relationRows, tableRows, targetRows } from './metadata-rows';
import { MetadataTarget } from './metadata-target';

/** One request of the panel. */
export type Load<T> =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly value: T }
  /** Dataverse answered that there is no such table or column */
  | { readonly status: 'missing' }
  | { readonly status: 'failed' };

/** What the header names. */
export interface PanelSubject {
  readonly kind: 'table' | 'column';
  readonly name: string;
  /** The table of a column, the table itself for a table */
  readonly table: string;
}

export type PanelState =
  | { readonly kind: 'message'; readonly subject: PanelSubject | null; readonly text: string; readonly action?: 'sign-in' | 'retry' }
  | { readonly kind: 'loading'; readonly subject: PanelSubject; readonly text: string }
  | { readonly kind: 'content'; readonly subject: PanelSubject; readonly rows: readonly PanelRow[]; readonly sections: readonly PanelSection[] };

export interface Connection {
  readonly hasEnvironment: boolean;
  readonly signInNeeded: boolean;
}

/** The state that asks for nothing from Dataverse, or null when the panel has to load the target. */
export function blockedState(target: MetadataTarget, { hasEnvironment, signInNeeded }: Connection): PanelState | null {
  if (!target.table) {
    return message(null, 'Choose a table in the form to see its metadata.');
  }
  if (target.kind === 'column' && !target.column) {
    return message(null, 'Choose a column in the form to see its metadata.');
  }
  if (!hasEnvironment) {
    return message(subjectOf(target), 'Connect to an environment to see the metadata.');
  }
  return signInNeeded ? message(subjectOf(target), 'Sign in to see the metadata.', 'sign-in') : null;
}

export function subjectOf({ kind, table, column }: MetadataTarget): PanelSubject {
  return { kind, name: (kind === 'table' ? table : column)!, table: table! };
}

export function tableState(subject: PanelSubject, table: Load<TableDetails | null>, links: Load<LinkEntityResponseModel>): PanelState {
  if (table.status !== 'ready' || !table.value) {
    return pending(subject, table.status);
  }

  const { logicalName } = table.value;
  const rows = links.status === 'ready' ? relationRows(logicalName, links.value) : null;
  const section = (id: 'oneToMany' | 'manyToOne' | 'manyToMany', title: string): PanelSection =>
    ({ id, title, status: rows ? 'ready' : 'loading', rows: rows?.[id] ?? [] });
  // The three sections come from one request: when it fails, one message stands in their place
  const sections: PanelSection[] = links.status === 'failed' || links.status === 'missing'
    ? [{ id: 'oneToMany', title: 'Relationships', status: 'failed', rows: [], error: `Could not load the relationships of ${logicalName}.` }]
    : [section('oneToMany', 'One to many'), section('manyToOne', 'Many to one'), section('manyToMany', 'Many to many')];

  return {
    kind: 'content',
    subject: { ...subject, name: logicalName, table: logicalName },
    rows: tableRows(table.value),
    sections
  };
}

/**
 * `owner` is asked only when the column is missing: it tells a wrong table name from a wrong column name.
 * `choices` is null for the types without choices.
 */
export function columnState(
  subject: PanelSubject,
  column: Load<ColumnDetails | null>,
  owner: Load<unknown> | null,
  choices: Load<readonly Choice[]> | null
): PanelState {
  if (column.status === 'missing') {
    if (owner?.status === 'ready') {
      return message(subject, `Column ${subject.name} not found in ${subject.table}.`);
    }
    return owner?.status === 'missing' ? message(subject, `Table ${subject.table} not found in this environment.`)
      : pending(subject, owner?.status ?? 'loading');
  }
  if (column.status !== 'ready' || !column.value) {
    return pending(subject, column.status);
  }

  const details = column.value;
  const sections: PanelSection[] = [];
  if (choices && CHOICE_TYPES.includes(details.attributeType)) {
    const rows = choices.status === 'ready' ? choiceRows(choices.value) : undefined;
    sections.push({ id: 'choices', title: 'Choices', ...sectionContent(choices.status, rows, `Could not load the choices of ${details.logicalName}.`) });
  }
  if (details.targets.length) {
    sections.push({ id: 'targets', title: 'Target tables', status: 'ready', rows: targetRows(details.targets) });
  }

  return { kind: 'content', subject: { ...subject, name: details.logicalName }, rows: columnRows(details), sections };
}

/** The panel is not ready yet, or cannot be. */
function pending(subject: PanelSubject, status: Load<unknown>['status']): PanelState {
  const what = subject.kind === 'table' ? 'table' : 'column';
  switch (status) {
    // Ready without a value: there is no environment, which the next state says
    case 'loading':
    case 'ready':
      return { kind: 'loading', subject, text: `Loading the ${what}…` };
    case 'missing':
      return message(subject, subject.kind === 'table'
        ? `Table ${subject.name} not found in this environment.`
        : `Column ${subject.name} not found in ${subject.table}.`);
    case 'failed':
      return message(subject, `Could not load the ${what} ${subject.name}.`, 'retry');
  }
}

function sectionContent(status: Load<unknown>['status'], rows: PanelRow[] | undefined, error: string): Pick<PanelSection, 'status' | 'rows' | 'error'> {
  if (status === 'ready') {
    return { status, rows: rows ?? [] };
  }
  return status === 'loading' ? { status, rows: [] } : { status: 'failed', rows: [], error };
}

function message(subject: PanelSubject | null, text: string, action?: 'sign-in' | 'retry'): PanelState {
  return { kind: 'message', subject, text, ...(action && { action }) };
}
