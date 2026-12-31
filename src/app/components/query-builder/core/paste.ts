/** Pasting the text of the clipboard into the query: what it holds, where it goes and why it cannot. */
import { xml } from '@codemirror/lang-xml';
import { EditorState } from '@codemirror/state';
import { NODE_TAGS, NODE_TYPES, NodeTag } from '../models/node-types';
import {
  FetchXmlReadOptions, ParsedElement, describeDiagnostic, firstOfMessages, ignoredTextWarning, readFetchXmlFragment
} from '../services/xml-parsing-services/fetch-xml-reader';
import { ModelNode } from './model-node';
import { treeFrom } from './parse';
import { render } from './render';
import { indexOf } from './tree-index';

export interface Clipping {
  readonly elements: readonly ParsedElement[];
  /** What is dropped from the text, one message each. The text between the elements is named after their new parent. */
  readonly warnings: (parentTag: NodeTag) => string[];
}

export interface Refusal {
  readonly refusal: string;
}

export interface PastePlace {
  readonly parentId: string;
  /** The nodes of its type go right after this one. */
  readonly afterId?: string;
}

/** A `<` that can start an element, a comment or a declaration. */
const MARKUP = /<[\p{L}_!?/]/u;

export function readClipping(text: string, options: FetchXmlReadOptions = {}): Clipping | Refusal {
  if (!text.trim()) return { refusal: 'There is no text in the clipboard.' };

  const noFetchXml = { refusal: 'The clipboard has no FetchXML.' };
  if (!MARKUP.test(text)) return noFetchXml;

  const state = EditorState.create({ doc: text, extensions: [xml()] });
  const { elements, ignored, diagnostics } = readFetchXmlFragment(state, options);

  if (elements.some(element => element.tagName === 'fetch')) {
    return { refusal: 'The clipboard has a whole query. Paste it in the XML editor.' };
  }

  const errors = diagnostics.filter(diagnostic => diagnostic.severity === 'error');
  if (errors.length) return { refusal: firstOfMessages(errors.map(error => describeDiagnostic(state, error))) };
  if (!elements.length) return noFetchXml;

  return {
    elements,
    warnings: parentTag => [
      ...ignored.map(run => ignoredTextWarning(parentTag, run)),
      ...diagnostics.filter(diagnostic => diagnostic.ignoredText)
    ].sort((a, b) => a.from - b.from).map(diagnostic => diagnostic.message)
  };
}

/**
 * Inside the target when every node may be there, else next to it. A copy of the target goes next to it: pasting a
 * filter on itself would nest it in itself.
 */
export function pastePlace(tree: ModelNode, targetId: string, nodes: readonly ModelNode[]): PastePlace | Refusal {
  const { byId, parentOf } = indexOf(tree);
  const target = byId.get(targetId)!;
  const parent = parentOf.get(targetId);

  const copyOfTarget = render(nodes[nodes.length - 1]).text === render(target).text;
  const places = [copyOfTarget ? undefined : target, parent].filter((place): place is ModelNode => !!place);
  const entities = nodes.filter(node => node.tag === 'entity').length;
  const accepts = (place: ModelNode, { tag }: ModelNode): boolean => NODE_TYPES[place.tag].children.includes(tag)
    && (tag !== 'entity' || (entities === 1 && !place.children.some(child => child.tag === 'entity')));

  const place = places.find(candidate => nodes.every(node => accepts(candidate, node)));
  if (place) return place === target ? { parentId: place.id } : { parentId: place.id, afterId: target.id };

  // The node that fits nowhere, else the first that does not fit the preferred place
  const culprit = nodes.find(node => !places.some(candidate => accepts(candidate, node)))
    ?? nodes.find(node => !accepts(places[0], node))!;

  if (culprit.tag === 'entity' && (entities > 1 || tree.children.some(child => child.tag === 'entity'))) {
    return { refusal: 'The query already has an <entity>.' };
  }

  return { refusal: `<${culprit.tag}> can only go inside ${parentsOf(culprit.tag)}.` };
}

/** The nodes of a clipping, as they would be in the tree: for checks, before they get their ids. */
export function nodesOf(elements: readonly ParsedElement[], newId: () => string = () => ''): ModelNode[] {
  return elements.map(element => treeFrom(element, newId));
}

/** `<entity>, <link-entity> or <filter>` */
function parentsOf(tag: NodeTag): string {
  const parents = NODE_TAGS.filter(parent => NODE_TYPES[parent].children.includes(tag)).map(parent => `<${parent}>`);
  return parents.length > 1 ? `${parents.slice(0, -1).join(', ')} or ${parents.at(-1)}` : parents[0];
}
