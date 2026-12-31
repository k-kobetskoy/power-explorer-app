import { xml } from '@codemirror/lang-xml';
import { EditorState } from '@codemirror/state';
import { holdsElementText, NODE_TYPES, NodeTag } from '../models/node-types';
import { FetchXmlDiagnostic, FetchXmlReadOptions, ParsedElement, readFetchXml } from '../services/xml-parsing-services/fetch-xml-reader';
import { IdSource, ModelNode, createNode } from './model-node';

export interface ParseOptions extends FetchXmlReadOptions {
  newId: IdSource;
}

/** The tree with what the reader warns about, or the reasons there is no tree. Tell them apart with `'errors' in result`. */
export type ParseResult =
  | { readonly tree: ModelNode; readonly warnings: readonly FetchXmlDiagnostic[] }
  | { readonly errors: readonly [FetchXmlDiagnostic, ...FetchXmlDiagnostic[]] };

export function parse(text: string, options: ParseOptions): ParseResult {
  return parseState(EditorState.create({ doc: text, extensions: [xml()] }), options);
}

/** For a text that is already in an editor, whose syntax tree is then reused. */
export function parseState(state: EditorState, options: ParseOptions): ParseResult {
  const { root, diagnostics } = readFetchXml(state, options);
  const [first, ...rest] = diagnostics.filter(diagnostic => diagnostic.severity === 'error');

  if (first) {
    return { errors: [first, ...rest] };
  }

  if (!root) {
    return { errors: [{ from: 0, to: 0, message: 'There is no FetchXML to parse.', severity: 'error', global: true }] };
  }

  return { tree: treeFrom(root, options.newId), warnings: diagnostics };
}

export function treeFrom(element: ParsedElement, newId: IdSource): ModelNode {
  const id = newId();
  const attributes = holdsElementText(element.tagName) && element.text
    ? [...element.attributes, { name: textAttributeName(element.tagName), value: element.text }]
    : element.attributes;

  return createNode(id, element.tagName, {
    attributes,
    children: element.children.map(child => treeFrom(child, newId)),
    comments: element.comments,
    disabled: element.disabled
  });
}

/** The name the element text is kept under, so that it is read and changed like an attribute. */
function textAttributeName(tag: NodeTag): string {
  return NODE_TYPES[tag].attributes.find(attribute => attribute.text)!.name;
}
