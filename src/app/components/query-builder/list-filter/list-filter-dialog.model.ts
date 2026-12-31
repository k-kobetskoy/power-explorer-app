import { matchRank } from '../control-panel/query-forms/helpers/suggestions';
import { FilterSource, FilterSourceKind, ListFilter, ListFilterChoice, isEmptyChoice, sameChoice } from '../models/list-filter';
import { Solution } from '../services/entity-services/solution-entity.service';

/** The most solutions or publishers the list of the dialog shows. */
export const SOURCE_LIMIT = 50;

/** A solution or a publisher the filter can be set to. */
export interface SourceOption {
  id: string;
  name: string;
  uniqueName: string;
  managed: boolean;
}

export function sourceOptions(solutions: Solution[], kind: FilterSourceKind): SourceOption[] {
  const options = kind === 'solution'
    ? solutions.map(({ id, name, uniqueName, managed }) => ({ id, name, uniqueName, managed }))
    : [...new Map(solutions.filter(solution => solution.publisher).map(solution => [solution.publisher!.id, solution.publisher!])).values()]
      .map(publisher => ({ ...publisher, managed: false }));

  return options.sort((first, second) => first.name.localeCompare(second.name));
}

/** The options of the list: all of them with the chosen one first, or the matches of the typed text by either name. */
export function foundOptions(options: SourceOption[], search: { text: string, typing: boolean }, chosenId: string | undefined):
  { shown: SourceOption[], more: boolean } {
  const text = search.text.trim().toLowerCase();
  const found = search.typing
    ? options.filter(option => matchRank(option.name, text) !== undefined || matchRank(option.uniqueName, text) !== undefined)
    : [...options].sort((first, second) => Number(second.id === chosenId) - Number(first.id === chosenId));

  return { shown: found.slice(0, SOURCE_LIMIT), more: found.length > SOURCE_LIMIT };
}

/** The option a typed text names, by either of its names. */
export function namedOption(options: SourceOption[], text: string): SourceOption | undefined {
  const typed = text.trim().toLowerCase();
  return options.find(option => option.name.toLowerCase() === typed)
    ?? options.find(option => option.uniqueName.toLowerCase() === typed);
}

export const sourceOf = (kind: FilterSourceKind, option: SourceOption): FilterSource => ({ kind, id: option.id, name: option.name });

/** Apply turns a new or changed choice on, and a choice that is off as it is. */
export function canApply(choice: ListFilterChoice, saved: ListFilter | undefined): boolean {
  return !isEmptyChoice(choice) && (!saved?.on || !sameChoice(choice, saved));
}

export function tableCountText(total: number, passing: number): string {
  const number = (value: number) => value.toLocaleString('en-US');
  if (!passing) return 'No table passes this filter';
  return passing === total ? `All ${number(total)} tables` : `${number(passing)} of ${number(total)} tables`;
}
