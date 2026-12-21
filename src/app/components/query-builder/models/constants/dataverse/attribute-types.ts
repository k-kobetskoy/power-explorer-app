export const AttributeType = {
    BIG_INT: 'BigInt',
    BOOLEAN: 'Boolean',
    CALENDAR_RULES: 'CalendarRules',
    CUSTOMER: 'Customer',
    DATE_TIME: 'DateTime',
    DECIMAL: 'Decimal',
    DOUBLE: 'Double',
    ENTITY_NAME: 'EntityName',
    FILE: 'File',
    IMAGE: 'Image',
    INTEGER: 'Integer',
    LOOKUP: 'Lookup',
    MANAGED_PROPERTY: 'ManagedProperty',
    MEMO: 'Memo',
    MONEY: 'Money',
    MULTI_SELECT_PICKLIST: 'MultiSelectPicklist',
    OWNER: 'Owner',
    PARTY_LIST: 'PartyList',
    PICKLIST: 'Picklist',
    STATE: 'State',
    STATUS: 'Status',
    STRING: 'String',
    UNIQUE_IDENTIFIER: 'Uniqueidentifier',
    VIRTUAL: 'Virtual'
} as const;
export type AttributeType = (typeof AttributeType)[keyof typeof AttributeType];


export function toAttributeType(value: string): AttributeType | null {
    const values = Object.values(AttributeType) as string[];
    return values.includes(value) 
        ? value as AttributeType 
        : null;
}