import { Observable, combineLatest, of } from 'rxjs';
import { distinctUntilChanged, map, switchMap } from 'rxjs/operators';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { AttributeNames } from '../../../models/constants/attribute-names';
import { QueryNode } from '../../../models/query-node';
import { joinTypeWarnings } from '../../../services/join-type-compatibility';
import { listOrEmpty$ } from './entity-metadata';

/** The trimmed value of an attribute of a node, and whether it is valid; follows the attribute being added or removed. */
function attributeState$(node: QueryNode, editorName: string): Observable<{ value: string; valid: boolean }> {
  return node.attributes$.pipe(
    map(attributes => attributes.find(attribute => attribute.editorName === editorName)),
    distinctUntilChanged(),
    switchMap(attribute => attribute
      ? combineLatest([attribute.value$, attribute.validationResult$]).pipe(
        map(([value, result]) => ({ value: (value ?? '').trim(), valid: result.isValid })))
      : of({ value: '', valid: true }))
  );
}

/** Where the columns of an entity come from, and when a load that failed is tried again. */
export interface JoinColumnSource {
  load: (entityName: string) => Observable<AttributeModel[]>;
  retryOn$: Observable<unknown>;
}

/**
 * What is wrong with the types of From and To of a link-entity node (see joinTypeWarnings). The form and the tree share it.
 * Nothing is loaded and nothing is said while the entity, its parent, From or To is empty or invalid, or without an
 * environment (the column lists are empty then). A list that fails to load counts as no warning.
 */
export function linkJoinWarnings$(link: QueryNode, source: JoinColumnSource): Observable<string[]> {
  const columns$ = (entityName: string) => listOrEmpty$(() => source.load(entityName),
    { empty: [] as AttributeModel[], retryOn$: source.retryOn$ }, `of entity ${entityName}`);

  // The parent changes when a link is put above this one
  return link.parentEntity$().pipe(
    switchMap(parent => parent ? combineLatest([
      attributeState$(link, AttributeNames.linkEntity),
      attributeState$(link, AttributeNames.linkFromAttribute),
      attributeState$(link, AttributeNames.linkToAttribute),
      attributeState$(parent, AttributeNames.entityName)
    ]) : of(null)),
    switchMap(states => {
      if (!states) {
        return of([] as string[]);
      }

      const [entity, from, to, parentEntity] = states;
      if ([entity, from, to, parentEntity].some(state => !state.value || !state.valid)) {
        return of([] as string[]);
      }

      return combineLatest([columns$(entity.value), columns$(parentEntity.value)]).pipe(
        map(([linkColumns, parentColumns]) => joinTypeWarnings(
          columnOf(linkColumns, from.value), columnOf(parentColumns, to.value)))
      );
    }),
    distinctUntilChanged((a, b) => a.length === b.length && a.every((message, index) => message === b[index]))
  );
}

function columnOf(columns: AttributeModel[], name: string): { name: string; attributeType: string } | null {
  const column = columns.find(candidate => candidate.logicalName.toLowerCase() === name.toLowerCase());
  return column ? { name: column.logicalName, attributeType: column.attributeType } : null;
}
