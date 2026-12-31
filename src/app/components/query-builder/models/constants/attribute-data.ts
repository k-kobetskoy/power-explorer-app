import { AttributeTreeViewDisplayStyle } from './attribute-tree-view-display-style';
import { NodeTag, findAttributeType } from '../node-types';
import { allOperatorNames, completionOperatorNames } from './condition-operators';

export interface IAttributeData {
    Order?: number,
    EditorName: string,
    TreeViewName?: string,
    TreeViewDisplayStyle?: AttributeTreeViewDisplayStyle,
    IgnoreFalseValues?: boolean,
    /** `false`: kept on the node, never written to the FetchXML. */
    Render?: boolean,
    /** What FetchXML does without the attribute; shown by forms and the tree, never written. */
    DefaultValue?: string
}

/** The data of a registry attribute (models/node-types.ts), or a plain pass-through for a name the registry does not know. */
export function getAttributeData(tag: NodeTag, attributeName: string): IAttributeData {
    const attribute = findAttributeType(tag, attributeName);

    return {
        Order: attribute?.order ?? 99,
        EditorName: attributeName,
        TreeViewName: attribute?.treeViewName,
        TreeViewDisplayStyle: attribute?.treeViewStyle ?? AttributeTreeViewDisplayStyle.none,
        IgnoreFalseValues: attribute?.ignoreFalse ?? false,
        Render: attribute?.render ?? true,
        DefaultValue: attribute?.defaultValue
    };
}

function view(tag: NodeTag, attributeName: string): IAttributeData {
    if (!findAttributeType(tag, attributeName)) {
        throw new Error(`<${tag}> has no attribute ${attributeName} in the node type registry`);
    }

    return getAttributeData(tag, attributeName);
}

// The classes below are views of the node type registry for the forms: `AttributeData.Link.Type` and so on.
// Only attributes with a form field are listed; the others are reached through the registry.

export class EntityAttributeData {
    static readonly Name = view('entity', 'name');
    static readonly Alias = view('entity', 'alias');
}

export class AttributeAttriubuteData {
    static readonly Name = view('attribute', 'name');
    static readonly Alias = view('attribute', 'alias');
    static readonly Aggregate = view('attribute', 'aggregate');
    static readonly GroupBy = view('attribute', 'groupby');
    static readonly Distinct = view('attribute', 'distinct');
    static readonly UserTimeZone = view('attribute', 'usertimezone');
    static readonly DateGrouping = view('attribute', 'dategrouping');
}

export class ConditionAttributeData {
    static readonly Entity = view('condition', 'entityname');
    static readonly Attribute = view('condition', 'attribute');
    static readonly Operator = view('condition', 'operator');
    static readonly Value = view('condition', 'value');
    static readonly ValueOf = view('condition', 'valueof');
}

export class FilterAttributeData {
    static readonly Type = view('filter', 'type');
    static readonly Hint = view('filter', 'hint');
    static readonly IsQuickFind = view('filter', 'isquickfindfields');
    static readonly OverrideRecordLimit = view('filter', 'overridequickfindrecordlimitenabled');
    static readonly BypassQuickFind = view('filter', 'overridequickfindrecordlimitdisabled');
}

export class LinkAttributeData {
    static readonly Entity = view('link-entity', 'name');
    static readonly Alias = view('link-entity', 'alias');
    static readonly Intersect = view('link-entity', 'intersect');
    static readonly Type = view('link-entity', 'link-type');
    static readonly From = view('link-entity', 'from');
    static readonly To = view('link-entity', 'to');
    static readonly Visible = view('link-entity', 'visible');
}

export class OrderAttributeData {
    static readonly Entity = view('order', 'entityname');
    static readonly Attribute = view('order', 'attribute');
    static readonly Alias = view('order', 'alias');
    static readonly Desc = view('order', 'descending');
}

export class FetchAttributeData {
    static readonly Top = view('fetch', 'top');
    static readonly Distinct = view('fetch', 'distinct');
    static readonly Aggregate = view('fetch', 'aggregate');
    static readonly TotalRecordsCount = view('fetch', 'returntotalrecordcount');
    static readonly RecordsPerPage = view('fetch', 'count');
    static readonly Page = view('fetch', 'page');
    static readonly LateMaterialize = view('fetch', 'latematerialize');
    static readonly UseRawOrderBy = view('fetch', 'useraworderby');
    static readonly PagingCookie = view('fetch', 'paging-cookie');
    static readonly DataSource = view('fetch', 'datasource');
    static readonly Options = view('fetch', 'options');
}

export class ValueAttributeData {
    static readonly InnerText = view('value', 'valuenodeinnertext');
}

export class AttributeData {

    static readonly Entity: typeof EntityAttributeData = EntityAttributeData;

    static readonly Attribute: typeof AttributeAttriubuteData = AttributeAttriubuteData;

    static readonly Condition: typeof ConditionAttributeData = ConditionAttributeData;

    static readonly Filter: typeof FilterAttributeData = FilterAttributeData;

    static readonly Link: typeof LinkAttributeData = LinkAttributeData;

    static readonly Order: typeof OrderAttributeData = OrderAttributeData;

    static readonly Root: typeof FetchAttributeData = FetchAttributeData;

    static readonly Value: typeof ValueAttributeData = ValueAttributeData;

    /** Every operator FetchXML accepts on a condition (learn.microsoft.com, FetchXML operators), sorted. */
    static readonly ConditionOperators: string[] = allOperatorNames();

    /** The operators the editor offers: every one except those Dataverse rejects. */
    static readonly CompletionConditionOperators: string[] = completionOperatorNames();

    static readonly AggregateFuncNames: string[] =[
        'avg',
        'count',
        'countcolumn',
        'max',
        'min',
        'sum'
    ]

    static readonly DateGroupingNames: string[] =[
        'day',
        'fiscal-period',
        'fiscal-year',
        'month',
        'quarter',
        'week',
        'year'
    ]
}
