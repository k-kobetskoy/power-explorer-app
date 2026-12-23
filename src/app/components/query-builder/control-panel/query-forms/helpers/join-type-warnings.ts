import { Observable, combineLatest, of } from 'rxjs';
import { distinctUntilChanged, map, switchMap } from 'rxjs/operators';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { Metadata } from '../../../core/metadata';
import { ModelNode, attributeValue } from '../../../core/model-node';
import { indexOf } from '../../../core/tree-index';
import { AttributeNames } from '../../../models/constants/attribute-names';
import { joinTypeWarnings } from '../../../services/join-type-compatibility';
import type { QueryChecks } from '../../../services/query-checks.service';
import { listOrEmpty$ } from './entity-metadata';

/** The names a link-entity joins by. */
interface Join {
  entity: string;
  from: string;
  parentEntity: string;
  to: string;
}

/** The verdicts of one tree. */
type NameChecks = Pick<QueryChecks, 'tree' | 'byNode'>;

/** Null while one of the names is empty, not valid or not checked yet. */
function joinOf({ tree, byNode }: NameChecks, linkId: string): Join | null {
  const { byId, ownerOf } = indexOf(tree);
  const link = byId.get(linkId);
  const parent = ownerOf.get(linkId);
  if (!link || !parent) {
    return null;
  }

  const validValue = (node: ModelNode, name: string): string => {
    const { problems, checkingFields } = byNode.get(node.id)!;
    const valid = !checkingFields.has(name) && !problems.some(problem => problem.field === name);
    return valid ? (attributeValue(node, name) ?? '').trim() : '';
  };

  const join = {
    entity: validValue(link, AttributeNames.entityName),
    from: validValue(link, AttributeNames.linkFromAttribute),
    parentEntity: validValue(parent, AttributeNames.entityName),
    to: validValue(link, AttributeNames.linkToAttribute)
  };
  return join.entity && join.from && join.parentEntity && join.to ? join : null;
}

function sameJoin(a: Join | null, b: Join | null): boolean {
  return a === b || (!!a && !!b && a.entity === b.entity && a.from === b.from && a.parentEntity === b.parentEntity && a.to === b.to);
}

/**
 * What the tree shows about the types of From and To, by the id of the link-entity. Only links that are part of the
 * query. It reads the columns the validation has loaded and asks for none: a list that is not there gives no warning.
 */
export function treeJoinWarnings(checks: NameChecks, metadata: Metadata): Map<string, string[]> {
  const columnsOf = (entityName: string): readonly AttributeModel[] => {
    const lookup = metadata.joinColumns(entityName);
    return lookup.state === 'loaded' ? lookup.data.usable : [];
  };
  const warnings = new Map<string, string[]>();

  for (const { id } of indexOf(checks.tree).links) {
    const join = joinOf(checks, id);
    if (!join) continue;

    const messages = joinTypeWarnings(columnOf(columnsOf(join.entity), join.from), columnOf(columnsOf(join.parentEntity), join.to));
    if (messages.length) warnings.set(id, messages);
  }

  return warnings;
}

/** Where the columns of an entity come from, and when a load that failed is tried again. */
export interface JoinColumnSource {
  load: (entityName: string) => Observable<AttributeModel[]>;
  retryOn$: Observable<unknown>;
}

/**
 * The same warnings for one link-entity, for its form, which loads the columns itself: turned-off links have them too.
 * Nothing is loaded and nothing is said while the entity, its parent, From or To is empty or invalid, or without an
 * environment (the column lists are empty then). A list that fails to load counts as no warning.
 */
export function linkJoinWarnings$(checks$: Observable<QueryChecks>, linkId: string, source: JoinColumnSource): Observable<string[]> {
  const columns$ = (entityName: string) => listOrEmpty$(() => source.load(entityName),
    { empty: [] as AttributeModel[], retryOn$: source.retryOn$ }, `of entity ${entityName}`);

  return checks$.pipe(
    map(checks => joinOf(checks, linkId)),
    distinctUntilChanged(sameJoin),
    switchMap(join => {
      if (!join) {
        return of([] as string[]);
      }

      return combineLatest([columns$(join.entity), columns$(join.parentEntity)]).pipe(
        map(([linkColumns, parentColumns]) => joinTypeWarnings(
          columnOf(linkColumns, join.from), columnOf(parentColumns, join.to)))
      );
    }),
    distinctUntilChanged((a, b) => a.length === b.length && a.every((message, index) => message === b[index]))
  );
}

function columnOf(columns: readonly AttributeModel[], name: string): { name: string; attributeType: string } | null {
  const column = columns.find(candidate => candidate.logicalName.toLowerCase() === name.toLowerCase());
  return column ? { name: column.logicalName, attributeType: column.attributeType } : null;
}
