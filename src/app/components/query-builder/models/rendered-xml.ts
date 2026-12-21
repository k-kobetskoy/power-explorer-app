import { QueryNode } from './query-node';

/** A part of the rendered text. Positions count characters of the text as the editor shows it (line breaks are `\n`). */
export interface TextRange {
  from: number;
  to: number;
}

/** Where a node sits in the rendered text. */
export interface NodeSpan {
  /** From the start of the line of the opening tag to the end of the line of the closing tag, comments inside included. */
  block: TextRange;
  /** The lines of the opening and the closing tag, which get the fill. A node on one line has one range. */
  tags: TextRange[];
}

/** The text of a query and where each node of the tree sits in it. They come from one render, so they always fit. */
export interface RenderedXml {
  text: string;
  spans: Map<QueryNode, NodeSpan>;
}
