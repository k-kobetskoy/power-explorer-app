export const AttributeNames = {
    
    conditionEntity: 'entityname',
    conditionAttribute: 'attribute',
    conditionOperator: 'operator',
    conditionValue: 'value',
    conditionValueOf: 'valueof',
    uiName: 'uiname',
    uiType: 'uitype',

    attributeName: 'name',
    attributeAlias: 'alias',
    attributeAggregate: 'aggregate',
    attributeGroupBy: 'groupby',
    attributeDistinct: 'distinct',
    attributeUserTimeZone: 'usertimezone',
    attributeDateGrouping: 'dategrouping',

    entityName: 'name',
    entityAlias: 'alias',

    filterType: 'type',
    filterHint: 'hint',
    filterIsQuickFind: 'isquickfindfields',
    filterOverrideRecordLimit: 'overridequickfindrecordlimitenabled',
    filterBypassQuickFind: 'overridequickfindrecordlimitdisabled',

    linkEntity: 'name',
    linkFromAttribute: 'from',
    linkToAttribute: 'to',
    linkType: 'link-type',
    linkAlias: 'alias',
    linkIntersect: 'intersect',
    linkVisible: 'visible',

    rootTop: 'top',
    rootDistinct: 'distinct',
    rootAggregate: 'aggregate',
    rootTotalRecordsCount: 'returntotalrecordcount',
    rootLateMaterialize: 'latematerialize',
    rootUseRawOrderBy: 'useraworderby',
    rootRecordsPerPage: 'count',
    rootPage: 'page',
    rootPagingCookie: 'paging-cookie',
    rootDataSource: 'datasource',
    rootOptions: 'options',

    orderAttribute: 'attribute',
    orderDescending: 'descending',
    orderAlias: 'alias',
    orderEntity: 'entityname',

    valueInnerText: 'valuenodeinnertext',

} as const;
export type AttributeNames = (typeof AttributeNames)[keyof typeof AttributeNames];
