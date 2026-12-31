/** The rows of the metadata panel, and what a search leaves of them. */
import { LinkEntityResponseModel, ManyToManyModel, RelationshipModel } from 'src/app/models/incoming/link/link-entity-response-model';
import { AttributeType } from '../models/constants/dataverse/attribute-types';
import { ColumnDetails, TableDetails } from '../services/entity-services/metadata-details.service';

/** One value that can be copied. */
export interface PanelCell {
  readonly text: string;
  /** What goes to the clipboard: a number has no separators there */
  readonly copy: string;
  /** What the value is, for the name of its button and the announcement of a copy */
  readonly name: string;
}

export interface PanelRow {
  readonly id: string;
  readonly kind: 'property' | 'choice' | 'relation' | 'target';
  /** Properties only */
  readonly label?: string;
  /** property: the value; choice: number and label; relation: two names and the schema name; target: the table */
  readonly cells: readonly PanelCell[];
  /** Stands between the two names of a relation */
  readonly separator?: string;
  /** The state of a status reason */
  readonly note?: string;
}

export type SectionId = 'choices' | 'targets' | 'oneToMany' | 'manyToOne' | 'manyToMany';

export interface PanelSection {
  readonly id: SectionId;
  readonly title: string;
  readonly status: 'loading' | 'ready' | 'failed';
  readonly rows: readonly PanelRow[];
  /** What the panel says when the rows could not be loaded */
  readonly error?: string;
}

export interface Choice {
  readonly value: number;
  readonly label: string;
  /** For a status reason */
  readonly stateName?: string;
}

const TYPE_NAMES: Record<string, string> = {
  [AttributeType.STRING]: 'Text',
  [AttributeType.MEMO]: 'Multiline text',
  [AttributeType.INTEGER]: 'Whole number',
  [AttributeType.BIG_INT]: 'Big integer',
  [AttributeType.DECIMAL]: 'Decimal',
  [AttributeType.DOUBLE]: 'Float',
  [AttributeType.MONEY]: 'Currency',
  [AttributeType.DATE_TIME]: 'Date and time',
  [AttributeType.PICKLIST]: 'Choice',
  [AttributeType.MULTI_SELECT_PICKLIST]: 'Choices',
  [AttributeType.STATE]: 'Status',
  [AttributeType.STATUS]: 'Status reason',
  [AttributeType.BOOLEAN]: 'Yes/No',
  [AttributeType.LOOKUP]: 'Lookup',
  [AttributeType.CUSTOMER]: 'Customer',
  [AttributeType.OWNER]: 'Owner',
  [AttributeType.PARTY_LIST]: 'Activity party',
  [AttributeType.UNIQUE_IDENTIFIER]: 'Unique identifier'
};

const REQUIRED_NAMES: Record<string, string> = {
  None: 'Optional',
  Recommended: 'Business recommended',
  ApplicationRequired: 'Business required',
  SystemRequired: 'System required'
};

const OWNERSHIP_NAMES: Record<string, string> = {
  UserOwned: 'User or team',
  OrganizationOwned: 'Organization'
};

export const CHOICE_TYPES: readonly string[] = [
  AttributeType.PICKLIST, AttributeType.MULTI_SELECT_PICKLIST, AttributeType.STATE, AttributeType.STATUS, AttributeType.BOOLEAN
];

export function tableRows(table: TableDetails): PanelRow[] {
  return properties([
    ['Display name', table.displayName],
    ['Plural name', table.pluralName],
    ['Logical name', table.logicalName],
    ['Schema name', table.schemaName],
    ['Set name', table.entitySetName],
    ['Description', table.description],
    ['Primary key', table.primaryIdAttribute],
    ['Name column', table.primaryNameAttribute],
    ['Ownership', OWNERSHIP_NAMES[table.ownershipType] ?? table.ownershipType],
    ['Origin', flag(table.isCustom, 'Custom', 'Standard')],
    ['Managed', flag(table.isManaged, 'Yes', 'No')]
  ]);
}

export function columnRows(column: ColumnDetails): PanelRow[] {
  return properties([
    ['Display name', column.displayName],
    ['Logical name', column.logicalName],
    ['Schema name', column.schemaName],
    ['Description', column.description],
    ['Type', TYPE_NAMES[column.attributeType] ?? column.typeName],
    ['Required', REQUIRED_NAMES[column.requiredLevel] ?? column.requiredLevel],
    ...typeProperties(column)
  ]);
}

export function choiceRows(choices: readonly Choice[]): PanelRow[] {
  return choices.map((choice): PanelRow => ({
    id: `choice:${choice.value}`,
    kind: 'choice',
    cells: [cell('Value', String(choice.value)), cell('Label', choice.label)],
    ...(choice.stateName && { note: choice.stateName })
  }));
}

export function targetRows(targets: readonly string[]): PanelRow[] {
  return targets.map((target): PanelRow => ({ id: `target:${target}`, kind: 'target', cells: [cell('Target table', target)] }));
}

export function relationRows(tableName: string, links: LinkEntityResponseModel): Record<'oneToMany' | 'manyToOne' | 'manyToMany', PanelRow[]> {
  const oneToMany = links.OneToManyRelationships.map((link: RelationshipModel) => relation(
    link.ReferencingEntityName, link.SchemaName,
    cell('Table', link.ReferencingEntityName), '.', cell('Column', link.ReferencingAttribute)));

  const manyToOne = links.ManyToOneRelationships.map((link: RelationshipModel) => relation(
    link.ReferencedEntityName, link.SchemaName,
    cell('Column', link.ReferencingAttribute), '→', cell('Table', link.ReferencedEntityName)));

  const manyToMany = (links.ManyToManyRelationships ?? []).map((link: ManyToManyModel) => {
    const other = link.Entity1LogicalName === tableName.toLowerCase() ? link.Entity2LogicalName : link.Entity1LogicalName;
    return relation(other, link.SchemaName, cell('Table', other), 'via', cell('Intersect table', link.IntersectEntityName));
  });

  return { oneToMany: sorted(oneToMany), manyToOne: sorted(manyToOne), manyToMany: sorted(manyToMany) };
}

export interface ShownSection extends PanelSection {
  /** The rows of the section before the search */
  readonly total: number;
}

export interface SearchResult {
  readonly rows: readonly PanelRow[];
  readonly sections: readonly ShownSection[];
  /** The rows the search found, in the properties and in the sections */
  readonly matches: number;
}

/**
 * The rows and sections that have the text, whatever the case. A section whose title has it keeps all its rows.
 * A section with nothing to show is left out, unless its rows did not arrive yet.
 */
export function search(rows: readonly PanelRow[], sections: readonly PanelSection[], text: string): SearchResult {
  const wanted = text.trim().toLowerCase();
  const found = (row: PanelRow): boolean => [row.label, row.note, ...row.cells.flatMap(value => [value.text, value.copy])]
    .some(part => part?.toLowerCase().includes(wanted));

  if (!wanted) {
    return { rows, sections: sections.map(section => ({ ...section, total: section.rows.length })), matches: 0 };
  }

  const foundRows = rows.filter(found);
  const foundSections = sections
    .map((section): ShownSection => ({
      ...section,
      total: section.rows.length,
      rows: section.title.toLowerCase().includes(wanted) ? section.rows : section.rows.filter(found)
    }))
    .filter(section => section.status !== 'ready' || section.rows.length > 0);

  return {
    rows: foundRows,
    sections: foundSections,
    matches: foundSections.reduce((sum, section) => sum + section.rows.length, foundRows.length)
  };
}

function typeProperties(column: ColumnDetails): [string, string | NumberValue | undefined][] {
  const range: [string, NumberValue | undefined][] = [['Minimum', number(column.minValue)], ['Maximum', number(column.maxValue)]];

  switch (column.attributeType) {
    case AttributeType.STRING:
    case AttributeType.MEMO:
      return [['Format', column.format], ['Max length', number(column.maxLength)]];
    case AttributeType.INTEGER:
      return [['Format', column.format === 'None' ? undefined : column.format], ...range];
    case AttributeType.BIG_INT:
      return range;
    case AttributeType.DECIMAL:
    case AttributeType.DOUBLE:
    case AttributeType.MONEY:
      return [...range, ['Precision', number(column.precision)]];
    case AttributeType.DATE_TIME:
      return [['Format', column.format], ['Behavior', column.dateTimeBehavior]];
    default:
      return [];
  }
}

interface NumberValue {
  readonly text: string;
  readonly copy: string;
}

// The ends of a 64-bit integer do not fit a JavaScript number: the answer arrives rounded
const INT64_MAX = 2 ** 63;

function number(value: number | undefined): NumberValue | undefined {
  if (value === undefined) return undefined;

  const exact = value >= INT64_MAX ? BigInt('9223372036854775807') : value <= -INT64_MAX ? BigInt('-9223372036854775808') : value;
  const format = (useGrouping: boolean) => exact.toLocaleString('en-US', { useGrouping, maximumFractionDigits: 20 });
  return { text: format(true), copy: format(false) };
}

/** An empty property is not shown. */
function properties(values: [string, string | NumberValue | undefined][]): PanelRow[] {
  return values.flatMap(([label, value]): PanelRow[] => {
    if (!value) return [];

    const content = typeof value === 'string' ? { text: value, copy: value } : value;
    return [{ id: `property:${label}`, kind: 'property', label, cells: [{ ...content, name: label }] }];
  });
}

function flag(value: boolean | undefined, yes: string, no: string): string {
  return value === undefined ? '' : value ? yes : no;
}

function cell(name: string, text: string): PanelCell {
  return { name, text, copy: text };
}

interface Relation {
  readonly other: string;
  readonly row: PanelRow;
}

function relation(other: string, schemaName: string, first: PanelCell, separator: string, second: PanelCell): Relation {
  return {
    other,
    row: { id: `relation:${schemaName}:${first.text}`, kind: 'relation', separator, cells: [first, second, cell('Schema name', schemaName)] }
  };
}

/** By the name of the other table, then by the schema name. */
function sorted(relations: Relation[]): PanelRow[] {
  return relations
    .sort((a, b) => a.other.localeCompare(b.other) || a.row.cells[2].text.localeCompare(b.row.cells[2].text))
    .map(({ row }) => row);
}
