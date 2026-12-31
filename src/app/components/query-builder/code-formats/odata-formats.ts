/** The formats that show the parts of the OData request: the Web API URL and the fields of List rows. */
import { findByNameInAnyCase } from '../core/metadata';
import { ModelNode, attributeValue } from '../core/model-node';
import { indexOf } from '../core/tree-index';
import { AttributeNames } from '../models/constants/attribute-names';
import { isFetchXmlTrue, valueUnlessFalse } from '../models/fetch-xml-boolean';
import {
  CodeContext, CodeLayout, CodeNote, CodeNotice, CodeReason, CodeSection, CodeTexts, DateZone, SectionedCodeFormat, codeOf
} from './code-format';
import { indentedFetchXml, oneLineFetchXml } from './fetch-xml-formats';
import { ODataQuery, convertToOData } from './odata';
import { runningTree } from './running-query';

/** https://learn.microsoft.com/power-apps/developer/data-platform/webapi/compose-http-requests-handle-errors */
export const GET_URL_LIMIT = 32768;
export const BATCH_URL_LIMIT = 65536;

const WHY = {
  tables: 'The URL needs the name of the table in the Web API.',
  relationships: 'OData needs them to name the links.',
  columns: 'OData needs them to write the values.',
  timeZone: 'OData needs it to write the dates.'
};

const ODATA_TEXTS: CodeTexts = {
  subject: 'the OData URL',
  cannot: {
    title: 'OData cannot express this query',
    lines: ['Change these nodes, or use the FetchXML URL below: it runs the same query as it is.']
  },
  columnLists: 'columns',
  namesTables: true,
  why: WHY,
  switchTo: null
};

const FIELD_TEXTS: CodeTexts = { ...ODATA_TEXTS, subject: 'the fields', cannot: { title: '', lines: [] } };

const FIELD_NAMES = ['Select columns', 'Filter rows', 'Sort By', 'Expand Query', 'Row count'] as const;

export const WEB_API_FORMAT: SectionedCodeFormat = {
  id: 'web-api',
  label: 'Web API URL',
  texts: ODATA_TEXTS,
  layout(tree, context, errorCount) {
    const address = addressOf(tree, context, 'the URLs');
    if ('kind' in address) {
      return address;
    }
    const running = runningTree(tree);
    const fetchXmlUrl = `${address.url}?fetchXml=${encodeURIComponent(oneLineFetchXml(tree))}`;
    const result = errorCount ? null : convertToOData(running, context.metadata, { dateZone: context.dateZone });
    const odataUrl = result?.kind === 'query' ? urlOf(address.url, result.query) : null;

    return {
      kind: 'sections',
      notices: [],
      sections: [
        {
          title: 'OData URL',
          texts: ODATA_TEXTS,
          result: result?.kind === 'query' ? codeOf(odataUrl!, true) : result,
          notices: result?.kind === 'query'
            ? [
              ...listNotices(result.query), ...dateNotices(result.query, context.dateZone), ...aliasNotices(result.query),
              ...pageSizeNotices(result.query), ...lengthNotices(odataUrl!)
            ]
            : []
        },
        {
          title: 'FetchXML URL',
          texts: ODATA_TEXTS,
          result: codeOf(fetchXmlUrl, true),
          notices: [...errorNotices(errorCount), ...lengthNotices(fetchXmlUrl)]
        }
      ]
    };
  }
};

export const POWER_AUTOMATE_FORMAT: SectionedCodeFormat = {
  id: 'power-automate',
  label: 'Power Automate',
  needsValidQuery: true,
  texts: FIELD_TEXTS,
  layout(tree, context) {
    const address = addressOf(tree, context, 'the fields');
    if ('kind' in address) {
      return address;
    }
    const running = runningTree(tree);
    const tableName: CodeSection = {
      title: 'Table name', hint: 'Enter as a custom value', texts: FIELD_TEXTS, result: codeOf(address.entitySet, true)
    };
    // The page says List rows takes no aggregates, but a flow ran them in Fetch Xml Query (PER-371, 2026-12-30)
    if (isFetchXmlTrue(attributeValue(running, AttributeNames.rootAggregate))) {
      return fetchXmlFields(running, tableName, aggregateReasons(running));
    }

    // The page says to write these encoded in Filter rows: https://learn.microsoft.com/power-automate/dataverse/list-rows
    const result = convertToOData(running, context.metadata, {
      dateZone: context.dateZone,
      escapeText: text => text.replace(/[&#+]/g, character => encodeURIComponent(character))
    });
    if (result.kind === 'needs') {
      return { kind: 'needs', needs: result.needs, texts: FIELD_TEXTS };
    }
    const reasons = result.kind === 'reasons'
      ? [...result.reasons, ...result.listRowsReasons] : result.query.listRowsReasons;
    if (result.kind === 'reasons' || reasons.length) {
      return fetchXmlFields(running, tableName, reasons);
    }
    return odataFields(result.query, tableName, context.dateZone);
  }
};

/** The address of the main table, or what the panel says while it cannot be made. */
function addressOf(tree: ModelNode, context: CodeContext, what: string): { url: string; entitySet: string } | CodeLayout {
  const { environmentUrl, metadata } = context;
  if (!environmentUrl) {
    return {
      kind: 'message',
      title: `Connect to an environment to see ${what}.`,
      lines: ['The address and the table name come from it.']
    };
  }
  const entities = metadata.entities();
  if (entities.state !== 'loaded') {
    return { kind: 'needs', needs: [{ key: { kind: 'entities' }, lookup: entities }], texts: ODATA_TEXTS };
  }
  const main = indexOf(tree).main!;
  const name = attributeValue(main, AttributeNames.entityName)!;
  const entitySet = findByNameInAnyCase(entities.data, name)?.entitySetName;
  if (!entitySet) {
    return { kind: 'message', title: `This environment has no table '${name}'.`, lines: [] };
  }
  return { url: `${environmentUrl.replace(/\/+$/, '')}/api/data/v9.2/${entitySet}`, entitySet };
}

/** Percent-encoded, but for the characters that OData is read by and that an address may hold. */
const encoded = (value: string): string =>
  encodeURIComponent(value).replace(/%(24|2C|2F|3A|3B|3D)/g, sequence => decodeURIComponent(sequence));

function urlOf(address: string, query: ODataQuery): string {
  const options = [
    ['$select', query.select],
    ['$filter', query.filter],
    ['$expand', query.expand],
    ['$orderby', query.orderby],
    ['$top', query.top === null ? null : `${query.top}`],
    ['$count', query.totalCount ? 'true' : null]
  ].flatMap(([name, value]) => value === null ? [] : [`${name}=${encoded(value)}`]);
  return options.length ? `${address}?${options.join('&')}` : address;
}

function fetchXmlFields(tree: ModelNode, tableName: CodeSection, reasons: readonly CodeReason[]): CodeLayout {
  const { nodes } = indexOf(tree);
  // In a flow distinct worked without a join, with a join it was not tried (PER-371)
  const distinct = isFetchXmlTrue(attributeValue(tree, AttributeNames.rootDistinct))
    && nodes.some(node => node.tag === 'link-entity');
  const grouped = nodes.some(node => isFetchXmlTrue(attributeValue(node, AttributeNames.attributeGroupBy)));
  const why: CodeSection = {
    title: 'Why not the separate fields', texts: FIELD_TEXTS, result: { kind: 'reasons', reasons: inTreeOrder(tree, reasons) }
  };
  const xml = indentedFetchXml(tree);
  const warnings = [
    ...(distinct ? ['List rows may ignore distinct. Check the result for repeated rows.'] : []),
    ...(xml.includes('@{') ? [`Power Automate may read '@{' in this field as the start of an expression.`] : [])
  ];
  const notices: CodeNotice[] = [
    ...warnings.map((text): CodeNotice => ({ severity: 'warning', text })),
    ...(grouped ? [{ severity: 'info', text: 'A group without a value comes without that field.' } as const] : [])
  ];
  return {
    kind: 'sections',
    notices: [{ severity: 'info', text: 'The separate fields cannot express this query. Fetch Xml Query takes it whole.' }],
    sections: [
      tableName,
      {
        title: 'Fetch Xml Query',
        texts: FIELD_TEXTS,
        result: codeOf(xml, true),
        notices
      },
      leaveEmpty(FIELD_NAMES),
      why
    ]
  };
}

function odataFields(query: ODataQuery, tableName: CodeSection, dateZone: DateZone): CodeLayout {
  const rows = query.top ?? query.pageSize;
  const values: Record<typeof FIELD_NAMES[number], string | null> = {
    'Select columns': query.select,
    'Filter rows': query.filter,
    'Sort By': query.orderby,
    'Expand Query': query.expand,
    'Row count': rows === null ? null : `${rows}`
  };
  const filled = FIELD_NAMES.flatMap((title): CodeSection[] => {
    const value = values[title];
    return value === null ? [] : [{ title, texts: FIELD_TEXTS, result: codeOf(value, true) }];
  });
  const empty = FIELD_NAMES.filter(title => values[title] === null);
  const total: CodeNotice[] = query.totalCount
    ? [{ severity: 'info', text: 'List rows does not return the total record count.' }] : [];

  return {
    kind: 'sections',
    notices: [...listNotices(query), ...dateNotices(query, dateZone), ...aliasNotices(query), ...total],
    sections: [tableName, ...filled, ...(empty.length ? [leaveEmpty(empty)] : [])]
  };
}

const leaveEmpty = (fields: readonly string[]): CodeNote => ({ note: `Leave empty: ${fields.join(', ')}.` });

function inTreeOrder(tree: ModelNode, reasons: readonly CodeReason[]): CodeReason[] {
  const order = new Map(indexOf(tree).nodes.map((node, at) => [node.id, at]));
  return [...reasons].sort((a, b) => order.get(a.nodeId)! - order.get(b.nodeId)!);
}

function aggregateReasons(tree: ModelNode): CodeReason[] {
  return indexOf(tree).nodes.flatMap(node => {
    if (node === tree) {
      return [{ nodeId: node.id, message: 'The query is an aggregate.' }];
    }
    if (node.tag !== 'attribute') {
      return [];
    }
    const aggregate = valueUnlessFalse(attributeValue(node, AttributeNames.attributeAggregate));
    const message = aggregate ? `The column is an aggregate: ${aggregate}.`
      : isFetchXmlTrue(attributeValue(node, AttributeNames.attributeGroupBy)) ? 'The column is grouped by.' : null;
    return message ? [{ nodeId: node.id, message }] : [];
  });
}

/** Rows of a list stand inside their row, so the number of rows is not the one of FetchXML. */
function listNotices({ lists, table, top }: ODataQuery): CodeNotice[] {
  if (!lists.length) {
    return [];
  }
  const names = lists.length > 1 ? `${lists.slice(0, -1).join(', ')} and ${lists[lists.length - 1]}` : lists[0];
  const counted = top === null ? '' : ` Top ${top} counts ${table} rows.`;
  return [{
    severity: 'warning',
    text: `Rows differ from Result: each ${table} comes once, with its ${names} rows as `
      + `${lists.length > 1 ? 'lists' : 'a list'} inside.${counted}`
  }];
}

function dateNotices({ localDates }: ODataQuery, dateZone: DateZone): CodeNotice[] {
  if (!localDates) {
    return [];
  }
  return [dateZone === 'user'
    ? { severity: 'info', text: 'Dates without a time zone are written for your Dataverse time zone.' }
    : {
      severity: 'warning',
      text: 'Dates without a time zone are written as UTC. Result reads them in your time zone, so the rows may differ.'
    }];
}

function aliasNotices({ aliases }: ODataQuery): CodeNotice[] {
  if (!aliases.length) {
    return [];
  }
  const names = aliases.map(({ alias, column }, at) => `${alias}${at ? '' : ' comes'} as ${column}`).join(', ');
  return [{ severity: 'info', text: `OData has no aliases: ${names}.` }];
}

function pageSizeNotices({ pageSize }: ODataQuery): CodeNotice[] {
  return pageSize === null ? [] : [{
    severity: 'info', text: `The page size is not part of the URL. Send the header Prefer: odata.maxpagesize=${pageSize}.`
  }];
}

function errorNotices(errorCount: number): CodeNotice[] {
  return errorCount ? [{
    severity: 'warning',
    text: `Dataverse may reject this URL until the ${errorCount === 1 ? 'error is' : 'errors are'} fixed.`
  }] : [];
}

export function lengthNotices(url: string): CodeNotice[] {
  if (url.length <= GET_URL_LIMIT) {
    return [];
  }
  const length = url.length.toLocaleString('en-US');
  return [{
    severity: 'warning',
    text: url.length <= BATCH_URL_LIMIT
      ? `This URL has ${length} characters, a GET request takes 32,768. Send it inside a $batch request, which takes 65,536.`
      : `This URL has ${length} characters. Dataverse takes 32,768, and 65,536 inside a $batch request.`
  }];
}
