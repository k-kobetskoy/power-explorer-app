import { LinkPlace, isFilterLinkType } from '../../../models/filtering-link';
import { LinkTypeOptions } from '../../../models/constants/ui/link-type-options';

/** A link type and what it does, for the Link type list. `value` is what goes into the XML. */
export interface LinkTypeOption {
  value: string;
  label: string;
  description: string;
}

export interface LinkTypeGroup {
  label: string | null;
  options: LinkTypeOption[];
}

// The descriptions follow Microsoft's link-entity reference
const JOIN_GROUPS: LinkTypeGroup[] = [
  { label: null, options: [
    { value: '', label: 'Default', description: 'inner, not written to the XML' },
    { value: 'inner', label: 'inner', description: 'Only rows that match in both' },
    { value: 'outer', label: 'outer', description: 'Also parent rows without a match' },
  ] },
  { label: 'Faster inner, one row per parent', options: [
    { value: 'exists', label: 'exists', description: 'EXISTS in the where clause' },
    { value: 'in', label: 'in', description: 'IN in the where clause' },
    { value: 'matchfirstrowusingcrossapply', label: 'matchfirstrowusingcrossapply', description: 'First matching row is enough' },
  ] },
];

const FILTER_OPTIONS: LinkTypeOption[] = [
  { value: 'any', label: 'any', description: 'A linked row passes the filters' },
  { value: 'not any', label: 'not any', description: 'No linked row passes, or there are none' },
  { value: 'all', label: 'all', description: 'Linked rows exist, but none passes' },
  { value: 'not all', label: 'not all', description: 'Same as any, despite the name' },
];

const FILTER_GROUP: LinkTypeGroup = { label: 'Keep the parent row when', options: FILTER_OPTIONS };

/**
 * The list of the Link type field at the place of the link: the filter types inside a filter, the join types
 * elsewhere. A type that does not work there but is in the node (it came from the XML) is the first item, so
 * the field shows it. It leaves the list once another type is picked.
 */
export function linkTypeGroups(place: LinkPlace | null, current: string): LinkTypeGroup[] {
  const groups = place === 'filter' ? [FILTER_GROUP] : JOIN_GROUPS;
  const stray = strayOption(place, current);
  return stray ? [{ label: null, options: [stray] }, ...groups] : groups;
}

function strayOption(place: LinkPlace | null, type: string): LinkTypeOption | null {
  if (!type || !LinkTypeOptions.includes(type)) return null;

  if (place === 'filter') {
    return isFilterLinkType(type) ? null : { value: type, label: type, description: 'Does not work inside a filter' };
  }
  if (!isFilterLinkType(type)) return null;

  return {
    value: type,
    label: type,
    description: place === 'link-entity' ? 'Does not work under a link-entity' : FILTER_OPTIONS.find(option => option.value === type)!.description
  };
}
