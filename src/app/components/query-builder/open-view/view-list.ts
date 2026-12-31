/** A view of a table, without its query: that one is read when the view is opened. */
export interface ViewModel {
  id: string;
  name: string;
  description: string;
  personal: boolean;
  /** `querytype` of Dataverse */
  queryType: number;
  isDefault: boolean;
}

/** The two lists of a table, in the order they are shown. A list that could not be loaded has its reason. */
export interface ViewList {
  views: ViewModel[];
  personalError?: string;
  systemError?: string;
}

export type ViewGroup = 'all' | 'personal' | 'system';

const PUBLIC_VIEW = 0;

const SERVICE_TYPES: Readonly<Record<number, string>> = {
  1: 'Advanced Find',
  2: 'Associated',
  4: 'Quick Find',
  64: 'Lookup'
};

/** The system views that are listed: the public ones and those of the types above. */
export const SYSTEM_VIEW_TYPES: readonly number[] = [PUBLIC_VIEW, ...Object.keys(SERVICE_TYPES).map(Number)];

export const viewTypeLabel = (view: ViewModel): string | null => view.personal ? null : SERVICE_TYPES[view.queryType] ?? null;

/** Every service type has a default view of its own: only the one of the public views is the default of the table. */
export const isDefaultView = (view: ViewModel): boolean => !view.personal && view.queryType === PUBLIC_VIEW && view.isDefault;

function rank(view: ViewModel): number {
  if (view.personal) return 0;
  if (isDefaultView(view)) return 1;
  return view.queryType === PUBLIC_VIEW ? 2 : 3;
}

/** Personal views, then the default view, the other public views and the service ones; each part by name. */
export function orderViews(views: readonly ViewModel[]): ViewModel[] {
  return [...views].sort((first, second) => rank(first) - rank(second) || first.name.localeCompare(second.name));
}

export function viewsOfGroup(views: readonly ViewModel[], group: ViewGroup): ViewModel[] {
  return group === 'all' ? [...views] : views.filter(view => view.personal === (group === 'personal'));
}

export function viewsByName(views: readonly ViewModel[], search: string): ViewModel[] {
  const wanted = search.trim().toLowerCase();
  return views.filter(view => view.name.toLowerCase().includes(wanted));
}

/** What could not be loaded. Null when both lists are there. */
export function loadErrorTitle({ personalError, systemError }: ViewList): string | null {
  if (personalError && systemError) return 'The views could not be loaded.';
  if (personalError) return 'Personal views could not be loaded.';
  return systemError ? 'System views could not be loaded.' : null;
}

/** What the dialog says instead of rows. Null when there are rows, or when a load error says why there are none. */
export function noViewsText(list: ViewList, group: ViewGroup, search: string): string | null {
  const ofGroup = viewsOfGroup(list.views, group);
  const failed = group === 'all' ? list.personalError || list.systemError
    : group === 'personal' ? list.personalError : list.systemError;

  if (!ofGroup.length) {
    if (failed) return null;
    if (!list.views.length && !list.personalError && !list.systemError) return 'This table has no views to open.';
    return `This table has no ${group} views.`;
  }

  return viewsByName(ofGroup, search).length ? null : `No views match “${search.trim()}”.`;
}
