/** The columns of such a link come back under their SchemaName, without the alias prefix. */
export const CROSS_APPLY_LINK_TYPE = 'matchfirstrowusingcrossapply';

export const LinkTypeOptions : string[] = [
    'inner',
    'outer',
    'any',
    'not any',
    'all',
    'not all',
    'exists',
    'in',
    CROSS_APPLY_LINK_TYPE
];