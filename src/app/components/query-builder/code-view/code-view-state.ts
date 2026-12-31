/** What the code panel shows for a query. */
import {
  CodeContext, CodeFormat, CodeNeed, CodeNotice, CodePart, CodeReason, CodeResult, CodeSection, CodeTexts, SectionedCodeFormat,
  isSectioned
} from '../code-formats/code-format';
import { hasEntity } from '../code-formats/running-query';
import { MetadataKey } from '../core/metadata';
import { ModelNode } from '../core/model-node';
import { indexOf } from '../core/tree-index';
import { Problem } from '../core/validate';
import { NODE_TYPES } from '../models/node-types';
import { isListedByExecute } from '../services/query-checks.service';
import type { TreeLabeller } from '../services/tree-labels.service';

/** A node that keeps the code from being shown, with what is wrong with it. */
export interface NodeItem {
  readonly nodeId: string;
  readonly type: string;
  /** '' when it would only repeat the type. */
  readonly label: string;
  readonly messages: readonly string[];
}

export interface CodeState {
  readonly kind: 'code';
  readonly parts: readonly CodePart[];
  readonly notices: readonly CodeNotice[];
  readonly errorCount: number;
  readonly firstErrorNodeId: string | null;
}

export interface MessageState {
  readonly kind: 'message';
  /** '' shows the nodes alone. */
  readonly title: string;
  readonly lines: readonly string[];
  readonly items: readonly NodeItem[];
  /** The lists to ask for again, when they failed to load. */
  readonly retry: readonly MetadataKey[];
  /** A format that says what this one cannot. */
  readonly switchTo: CodeTexts['switchTo'];
}

export interface LoadingState {
  readonly kind: 'loading';
  readonly title: string;
  /** The lists that were not asked for yet. */
  readonly load: readonly MetadataKey[];
}

export interface SectionState {
  readonly title: string;
  readonly hint?: string;
  readonly state: CodeState | MessageState | LoadingState;
}

export type SectionBlock = SectionState | { readonly note: string };

export type CodeViewState =
  | CodeState
  | MessageState
  | LoadingState
  | { readonly kind: 'sections'; readonly notices: readonly CodeNotice[]; readonly blocks: readonly SectionBlock[] };

export interface CodeViewInput {
  readonly format: CodeFormat;
  readonly tree: ModelNode;
  readonly problems: readonly Problem[];
  readonly context: CodeContext;
  readonly signInNeeded: boolean;
  /** A list that failed is being asked for again. */
  readonly retrying: boolean;
  /** Names the nodes as the tree does. */
  readonly labeller: TreeLabeller;
}

export function codeViewState(input: CodeViewInput): CodeViewState {
  const { format, tree, problems, context } = input;
  if (!hasEntity(tree)) {
    return message('Choose an entity to see the code.');
  }

  // A check that could not be made says nothing about the query
  const errors = problems.filter(problem => isListedByExecute(problem) && problem.kind !== 'couldNotCheck');
  if (format.needsValidQuery && errors.length) {
    return errorsState(input, errors, format.texts!);
  }
  if (isSectioned(format)) {
    return sectionsState(input, format, errors);
  }

  const result = format.convert(tree, context);
  return result.kind === 'code'
    ? codeState(input, result.parts, format.notices?.(result.parts, context) ?? [], errors)
    : withoutCode(input, result, format.texts!);
}

function sectionsState(input: CodeViewInput, format: SectionedCodeFormat, errors: readonly Problem[]): CodeViewState {
  const layout = format.layout(input.tree, input.context, errors.length);
  switch (layout.kind) {
    case 'message':
      return message(layout.title, { lines: layout.lines });
    case 'needs':
      return needsState(input, layout.needs, layout.texts);
    case 'sections':
      return {
        kind: 'sections',
        notices: layout.notices,
        blocks: layout.sections.map(block => 'note' in block ? block : sectionState(input, block, errors))
      };
  }
}

function sectionState(input: CodeViewInput, { title, hint, result, texts, notices }: CodeSection, errors: readonly Problem[]): SectionState {
  let state: SectionState['state'];
  if (!result) {
    state = errorsState(input, errors, texts);
  } else if (result.kind === 'code') {
    state = codeState(input, result.parts, notices ?? [], []);
  } else {
    state = withoutCode(input, result, texts);
  }
  return { title, hint, state };
}

function codeState(
  input: CodeViewInput, parts: readonly CodePart[], notices: readonly CodeNotice[], errors: readonly Problem[]
): CodeState {
  return {
    kind: 'code',
    parts,
    notices,
    errorCount: errors.length,
    firstErrorNodeId: errors.length ? nodeItems(input, errors)[0].nodeId : null
  };
}

function errorsState(input: CodeViewInput, errors: readonly Problem[], { subject, switchTo }: CodeTexts): MessageState {
  return message(`Fix ${count(errors.length, 'error')} to see ${subject}`, { items: nodeItems(input, errors), switchTo });
}

function withoutCode(
  input: CodeViewInput, result: Exclude<CodeResult, { kind: 'code' }>, texts: CodeTexts
): MessageState | LoadingState {
  return result.kind === 'needs' ? needsState(input, result.needs, texts) : reasonsState(input, result.reasons, texts);
}

function reasonsState(input: CodeViewInput, reasons: readonly CodeReason[], { cannot, switchTo }: CodeTexts): MessageState {
  return message(cannot.title, { lines: cannot.lines, items: nodeItems(input, reasons), switchTo });
}

function needsState(
  { context: { environmentUrl }, signInNeeded, retrying }: CodeViewInput, needs: readonly CodeNeed[], texts: CodeTexts
): MessageState | LoadingState {
  const why = (of: readonly CodeNeed[]): string => {
    const kinds = of.map(need => need.key.kind);
    return kinds.every(kind => kind === 'entities') ? texts.why.tables
      : kinds.every(kind => kind === 'userTimeZone') ? texts.why.timeZone!
        : kinds.includes('relationships') ? texts.why.relationships : texts.why.columns;
  };
  const onlyTables = needs.every(need => need.key.kind === 'entities');
  const lists = onlyTables ? 'the tables' : texts.namesTables ? listsOf(needs, texts) : `the ${texts.columnLists}`;
  const offer = { lines: [why(needs)], switchTo: texts.switchTo };

  if (signInNeeded) {
    return message(`Sign in to load ${lists}.`, offer);
  }
  if (!environmentUrl) {
    return message(`Connect to an environment to load ${lists}.`, offer);
  }

  const failed = needs.filter(need => need.lookup.state === 'failed');
  if (failed.length && !retrying) {
    const reasons = failed.flatMap(({ lookup }) => lookup.state === 'failed' ? [lookup.message.replace(/^Could not check: /, '')] : []);
    return message(`Could not load ${listsOf(failed, texts)}.`, {
      lines: [why(failed), ...new Set(reasons)],
      retry: failed.map(need => need.key),
      switchTo: texts.switchTo
    });
  }

  return {
    kind: 'loading',
    title: `Loading ${listsOf(needs, texts)}…`,
    load: needs.filter(need => need.lookup.state === 'missing').map(need => need.key)
  };
}

function listsOf(needs: readonly CodeNeed[], { columnLists }: CodeTexts): string {
  const listed = (relationships: boolean, what: string): string[] => {
    const tables = needs.flatMap(({ key }) => !('entityName' in key) || (key.kind === 'relationships') !== relationships
      ? [] : [key.entityName]);
    return tables.length ? [`the ${what} of ${[...new Set(tables)].join(', ')}`] : [];
  };
  const zone = needs.some(({ key }) => key.kind === 'userTimeZone') ? ['your time zone'] : [];
  return [...listed(true, 'relationships'), ...listed(false, columnLists), ...zone].join(' and ') || 'the tables';
}

function message(title: string, rest: Partial<MessageState> = {}): MessageState {
  return { kind: 'message', title, lines: [], items: [], retry: [], switchTo: null, ...rest };
}

/** One entry per node, in the order of the tree. A problem of no node is one of the query. */
function nodeItems(
  { tree, labeller }: CodeViewInput, problems: readonly { readonly nodeId: string | null; readonly message: string }[]
): NodeItem[] {
  const labelOf = labeller(tree);
  const messages = new Map<string, string[]>();
  for (const problem of problems) {
    const id = problem.nodeId ?? tree.id;
    messages.set(id, [...(messages.get(id) ?? []), problem.message]);
  }
  return indexOf(tree).nodes.flatMap(node => {
    const own = messages.get(node.id);
    if (!own) {
      return [];
    }
    const type = NODE_TYPES[node.tag].label;
    const { text } = labelOf(node);
    return [{ nodeId: node.id, type, label: text.toLowerCase() === type.toLowerCase() ? '' : text, messages: own }];
  });
}

const count = (amount: number, noun: string): string => `${amount} ${noun}${amount === 1 ? '' : 's'}`;
