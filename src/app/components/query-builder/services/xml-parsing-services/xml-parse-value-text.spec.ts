import { TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { XmlParseService } from './xml-parse.service';
import { ParsedElement, readFetchXml } from './fetch-xml-reader';
import { NodeTreeService } from '../node-tree.service';
import { QueryRenderService } from '../query-render.service';
import { ValueAttributeData } from '../../models/constants/attribute-data';
import { provideQueryBuilderTesting } from '../query-builder-test-providers';

const NBSP = '\u00a0';

const inCondition = (values: string): string =>
  `<fetch><entity name="account"><filter><condition attribute="a" operator="in">${values}</condition></filter></entity></fetch>`;

describe('Text of <value>', () => {
  const stateOf = (text: string) => EditorState.create({ doc: text, extensions: [xml()] });

  function valueTexts(values: string): string[] {
    const { root } = readFetchXml(stateOf(inCondition(values)));
    const condition = root!.children[0].children[0].children[0] as ParsedElement;
    return condition.children.map(child => child.text);
  }

  describe('the reader', () => {
    const cases: [string, string, string][] = [
      ['keeps the spaces around the text', '<value> padded </value>', ' padded '],
      ['keeps spaces written as references', '<value>&#32;x&#32;</value>', ' x '],
      ['removes the layout around the text', '<value>\n  x\n</value>', 'x'],
      ['keeps a space written as a reference inside the layout', '<value>\n  &#32;x\n</value>', ' x'],
      ['removes the leading layout and keeps the trailing spaces', '<value>  \n x  </value>', 'x  '],
      ['keeps the leading spaces and removes the trailing layout', '<value>  x \n</value>', '  x'],
      ['keeps a text of spaces only', '<value>  </value>', '  '],
      ['removes a text of layout only', '<value>\n  </value>', ''],
      ['treats CR and LF as a line break', '<value>\r\n  x\r\n</value>', 'x'],
      ['sees through a comment', '<value>\n  <!-- n -->\n  x\n</value>', 'x'],
      ['keeps the spaces of a CDATA section', '<value><![CDATA[ x ]]></value>', ' x '],
      ['keeps the layout inside a CDATA section', '<value><![CDATA[\nx\n]]></value>', '\nx\n'],
      ['keeps a line break written as a reference', '<value>&#10;x</value>', '\nx'],
      ['keeps a no-break space on the edges', `<value>${NBSP}x${NBSP}</value>`, `${NBSP}x${NBSP}`],
      ['keeps a no-break space next to the layout', `<value>\n${NBSP}x${NBSP}\n</value>`, `${NBSP}x${NBSP}`],
      ['keeps the spaces inside the text', '<value>a  b</value>', 'a  b'],
    ];

    for (const [title, input, expected] of cases) {
      it(title, () => expect(valueTexts(input)).toEqual([expected]));
    }

    it('reads each <value> on its own', () => {
      expect(valueTexts('<value> 1 </value>\n<value>\n 2\n</value>')).toEqual([' 1 ', '2']);
    });
  });

  describe('the round trip tree, XML, Parse', () => {
    let parseService: XmlParseService;
    let nodeTreeService: NodeTreeService;
    let renderService: QueryRenderService;
    let view: EditorView;

    const parse = (text: string) => {
      view?.destroy();
      view = new EditorView({ state: stateOf(text) });
      parseService.parseXmlManually(view);
      tick(50);
    };

    const treeValues = () => [...nodeTreeService.getNodeTree().value]
      .filter(node => node.tagName === 'value')
      .map(node => node.attributes$.value.find(a => a.editorName === ValueAttributeData.InnerText.EditorName)?.value$.value);

    beforeEach(() => {
      TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
      parseService = TestBed.inject(XmlParseService);
      nodeTreeService = TestBed.inject(NodeTreeService);
      renderService = TestBed.inject(QueryRenderService);
    });

    afterEach(() => view?.destroy());

    it('keeps spaces on the edges of a value', fakeAsync(() => {
      parse(inCondition('<value>&#32;padded&#32;</value>'));
      expect(treeValues()).toEqual([' padded ']);

      const rendered = renderService.renderXmlRequest();
      expect(rendered).toContain('<value> padded </value>');

      parse(rendered);
      expect(treeValues()).toEqual([' padded ']);
      flush();
    }));

    it('keeps line breaks on the edges of a value', fakeAsync(() => {
      parse(inCondition('<value>&#10;x&#13;&#10;</value>'));
      expect(treeValues()).toEqual(['\nx\r\n']);

      const rendered = renderService.renderXmlRequest();
      expect(rendered).toContain('<value>&#10;x&#13;&#10;</value>');

      parse(rendered);
      expect(treeValues()).toEqual(['\nx\r\n']);
      flush();
    }));

    it('reads formatted XML without its layout and renders it on one line', fakeAsync(() => {
      parse(inCondition('\n<value>\n  x\n</value>\n'));
      expect(treeValues()).toEqual(['x']);
      expect(renderService.renderXmlRequest()).toContain('<value>x</value>');
      flush();
    }));
  });
});
