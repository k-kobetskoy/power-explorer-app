/** The formats that carry the FetchXML itself, so they say every query. */
import { ModelNode } from '../core/model-node';
import { XmlStyle, render } from '../core/render';
import { escapeXmlAttribute, escapeXmlText } from '../models/xml-escape';
import { CodeNotice, SingleCodeFormat, codeOf } from './code-format';
import { runningTree } from './running-query';

/** The longest command line of cmd: https://learn.microsoft.com/troubleshoot/windows-client/shell-experience/command-line-string-limitation */
export const CMD_LINE_LIMIT = 8191;

const fetchXml = (tree: ModelNode, style?: XmlStyle): string => render(runningTree(tree), style).text;

/** For an XML attribute in single quotes: the double quote stays, the single quote does not. */
function singleQuotedAttribute(value: string): string {
  return escapeXmlAttribute(value).replace(/&quot;/g, '"').replace(/'/g, '&apos;');
}

const lineBreaksAsReferences = (text: string): string => text.replace(/\r/g, '&#13;').replace(/\n/g, '&#10;');

const SINGLE_QUOTED: XmlStyle = {
  quote: "'",
  attribute: singleQuotedAttribute,
  text: value => lineBreaksAsReferences(escapeXmlText(value))
};

/**
 * What cmd, PowerShell and bash read inside double quotes, and the characters PowerShell takes for quotes
 * (U+2018 to U+201F) or a terminal for a line break, and the tab, which a shell may complete on paste.
 * As XML references the query stays the same.
 */
const SHELL_CHARACTERS = /[\t%$`!\\\u0085\u2018-\u201F\u2028\u2029]/g;

function shellSafe(escaped: string): string {
  return escaped.replace(/"/g, '&quot;').replace(SHELL_CHARACTERS, character => `&#${character.charCodeAt(0)};`);
}

const SHELL_STYLE: XmlStyle = {
  quote: "'",
  attribute: value => shellSafe(singleQuotedAttribute(value)),
  text: value => shellSafe(lineBreaksAsReferences(escapeXmlText(value)).replace(/'/g, '&apos;'))
};

/** The query without the line breaks of the editor, for an address. The values keep theirs as references. */
export function oneLineFetchXml(tree: ModelNode): string {
  return fetchXml(tree, SINGLE_QUOTED).split('\n').map(line => line.trim()).join('');
}

export const indentedFetchXml = (tree: ModelNode): string => fetchXml(tree);

export const FETCH_EXPRESSION_FORMAT: SingleCodeFormat = {
  id: 'fetch-expression',
  label: 'C# FetchExpression',
  convert: tree => codeOf([
    `var fetchXml = @"${fetchXml(tree, SINGLE_QUOTED).replace(/"/g, '""')}";`,
    '',
    'var result = service.RetrieveMultiple(new FetchExpression(fetchXml));'
  ].join('\n'))
};

export const JAVASCRIPT_FORMAT: SingleCodeFormat = {
  id: 'javascript',
  label: 'JavaScript',
  convert: tree => codeOf(`const fetchXml = \`${fetchXml(tree).replace(/\\|`|\$\{/g, '\\$&')}\`;`)
};

export const PAC_FORMAT: SingleCodeFormat = {
  id: 'pac',
  label: 'Power Platform CLI',
  convert: (tree, { environmentUrl }) => {
    // The structure of the XML needs no line breaks, and the values have none left
    const xml = fetchXml(tree, SHELL_STYLE).split('\n').map(line => line.trim()).join('');
    const environment = environmentUrl ? ` --environment ${environmentUrl.replace(/\/+$/, '')}` : '';
    return codeOf(`pac env fetch${environment} --xml "${xml}"`, true);
  },
  notices: ([{ text }], { environmentUrl }) => {
    const notices: CodeNotice[] = [];
    if (text.length > CMD_LINE_LIMIT) {
      notices.push({ severity: 'warning', text: 'This command is too long for cmd (8,191 characters). Use PowerShell or bash.' });
    }
    if (!environmentUrl) {
      notices.push({ severity: 'info', text: 'Runs in the environment selected in pac.' });
    }
    return notices;
  }
};
