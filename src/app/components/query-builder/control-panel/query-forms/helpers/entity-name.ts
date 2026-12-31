import { EntityModel } from 'src/app/models/incoming/environment/entity-model';

/**
 * The entity the text of an entity field names: the spaces around it cut, and a name that differs from an entity
 * only by case is that entity (the list holds the exact logical name). Any other text stays as typed.
 */
export function resolveEntityName(text: string | null, entities: EntityModel[]): string {
  const typed = (text ?? '').trim();

  return entities.find(entity => entity.logicalName === typed)?.logicalName
    ?? entities.find(entity => entity.logicalName.toLowerCase() === typed.toLowerCase())?.logicalName
    ?? typed;
}

/** The text is the name of one of the entities, as `resolveEntityName` reads it. */
export function namesEntity(text: string | null, entities: EntityModel[]): boolean {
  const name = resolveEntityName(text, entities);
  return entities.some(entity => entity.logicalName === name);
}

/**
 * The option an autocomplete is about to select on Enter, as the `attribute` of its element says. Read in the
 * capture phase: the autocomplete selects the highlighted option, then closes and forgets it.
 */
export function highlightedOption(input: HTMLInputElement, attribute: string): string | null {
  const listId = input.getAttribute('aria-controls');
  const highlighted = listId ? document.getElementById(listId)?.querySelector<HTMLElement>(`[data-highlighted][${attribute}]`) : null;
  return highlighted?.getAttribute(attribute) ?? null;
}
