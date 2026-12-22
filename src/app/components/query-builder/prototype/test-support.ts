// PER-236 prototype. Test helpers only.
import { TestBed } from '@angular/core/testing';
import { xml } from '@codemirror/lang-xml';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { QueryNode } from '../models/query-node';
import { NodeTreeService } from '../services/node-tree.service';
import { XmlParseService } from '../services/xml-parsing-services/xml-parse.service';

/** Puts the query into the old tree the way Parse does. */
export function parseIntoTree(text: string): QueryNode {
  const view = new EditorView({ state: EditorState.create({ doc: text, extensions: [xml()] }) });
  const result = TestBed.inject(XmlParseService).parseXmlManually(view);
  view.destroy();
  if (!result.success) throw new Error('The query did not parse');
  return TestBed.inject(NodeTreeService).getNodeTree().value.root;
}
