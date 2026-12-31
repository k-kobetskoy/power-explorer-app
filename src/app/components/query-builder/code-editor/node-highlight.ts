import { foldState, foldedRanges } from '@codemirror/language';
import { EditorState, Extension, Range, StateEffect, StateField } from '@codemirror/state';
import { Decoration, DecorationSet, EditorView, GutterMarker, gutter } from '@codemirror/view';
import { NodeSpan, TextRange } from '../models/rendered-xml';

/** Sets the node whose lines are marked, or none. */
export const setNodeHighlight = StateEffect.define<NodeSpan | null>();

/**
 * The marked node. Any change of the text drops it: the positions of the span belong to the text
 * of the render, so the component sets it again once the text is that text.
 */
export const nodeHighlightField = StateField.define<NodeSpan | null>({
  create: () => null,
  update(span, transaction) {
    const set = transaction.effects.filter(effect => effect.is(setNodeHighlight)).pop();
    return set ? set.value : transaction.docChanged ? null : span;
  }
});

/** The outer folded block that hides the position, or null when the position is visible. */
export function foldHiding(state: EditorState, position: number): TextRange | null {
  let outer: TextRange | null = null;
  foldedRanges(state).between(position, position, (from, to) => {
    if (from < position && position < to && (!outer || from < outer.from)) {
      outer = { from, to };
    }
  });
  return outer;
}

/**
 * Where to look for the node on the screen: its opening tag, which holds its attributes. Inside a folded
 * block that is the line of the block, which is all there is to see of the node.
 */
export function nodeViewPosition(state: EditorState, span: NodeSpan): number {
  const opening = span.tags[0].from;
  return foldHiding(state, opening)?.from ?? opening;
}

/** The fill for the lines of the tags; for a node in a folded block, a mark on the line of the block. */
function highlightDecorations(state: EditorState): DecorationSet {
  const span = state.field(nodeHighlightField);
  if (!span) {
    return Decoration.none;
  }

  const hiddenBy = foldHiding(state, span.tags[0].from);
  if (hiddenBy) {
    return Decoration.set(Decoration.line({ class: 'pe-node-hidden' }).range(state.doc.lineAt(hiddenBy.from).from));
  }

  const lines: Range<Decoration>[] = [];
  const tagLine = Decoration.line({ class: 'pe-node-tag-line' });
  for (const tag of span.tags) {
    for (let line = state.doc.lineAt(tag.from); ; line = state.doc.line(line.number + 1)) {
      lines.push(tagLine.range(line.from));
      if (line.to >= tag.to) break;
    }
  }
  return Decoration.set(lines, true);
}

/** A bar of 2px in its own column of the gutter, so the text does not move. */
class StripeMarker extends GutterMarker {
  override toDOM(): Node {
    const stripe = document.createElement('div');
    stripe.className = 'pe-node-stripe';
    return stripe;
  }
}

const stripeMarker = new StripeMarker();

/** The line of the block of the node, also when the block is folded into one line. */
const stripeGutter = gutter({
  class: 'pe-node-stripe-gutter',
  lineMarker(view, line) {
    const span = view.state.field(nodeHighlightField);
    return span && line.from <= span.block.to && line.to >= span.block.from ? stripeMarker : null;
  },
  lineMarkerChange: update =>
    update.startState.field(nodeHighlightField) !== update.state.field(nodeHighlightField)
    || update.startState.field(foldState) !== update.state.field(foldState)
});

/**
 * Marks the lines of one node in the editor: its tags are filled, its whole block gets a bar in the gutter.
 * Add it last in the list of extensions: the bar is the last column of the gutter.
 */
export function nodeHighlight(): Extension {
  return [
    nodeHighlightField,
    EditorView.decorations.compute([nodeHighlightField, foldState], highlightDecorations),
    stripeGutter
  ];
}

/** Whether the line of the position is whole inside the part of the editor that is not covered. */
export function isLineVisible(view: EditorView, position: number, coveredAtBottom: number): boolean {
  const block = view.lineBlockAt(position);
  const padding = view.documentPadding.top;
  const { scrollTop, clientHeight } = view.scrollDOM;
  return padding + block.top >= scrollTop && padding + block.bottom <= scrollTop + clientHeight - coveredAtBottom;
}
