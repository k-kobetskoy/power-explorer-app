import { ComponentFixture, TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { ControlPanelComponent } from './control-panel.component';
import { RootFormComponent } from './query-forms/root-form/root-form.component';
import { XmlParseService } from '../services/xml-parsing-services/xml-parse.service';
import { QueryRenderService } from '../services/query-render.service';
import { NodeTreeService } from '../services/node-tree.service';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
import { renderFetchXml } from '../services/query-render.service';
import { QueryNode } from '../models/query-node';

describe('ControlPanelComponent after Parse', () => {
  let fixture: ComponentFixture<ControlPanelComponent>;
  let view: EditorView;

  function parse(text: string): void {
    view?.destroy();
    view = new EditorView({ state: EditorState.create({ doc: text, extensions: [xml()] }) });
    // Parse keeps the selected path, so the root form shows only while the root is selected
    const nodeTreeService = TestBed.inject(NodeTreeService);
    nodeTreeService.selectedNode$ = nodeTreeService.getNodeTree().value.root;
    expect(TestBed.inject(XmlParseService).parseXmlManually(view).success).toBeTrue();
    tick(50);
    fixture.detectChanges();
  }

  function rootForm(): RootFormComponent {
    return fixture.debugElement.query(By.directive(RootFormComponent)).componentInstance;
  }

  function formValues() {
    const form = rootForm();
    return {
      top: form.topFormControl.value,
      page: form.pageFormControl.value,
      distinct: form.distinctFormControl.value,
      aggregate: form.aggregateFormControl.value,
    };
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ControlPanelComponent],
      providers: [...provideQueryBuilderTesting()]
    });
    TestBed.inject(NodeTreeService);
    TestBed.inject(QueryRenderService);
    fixture = TestBed.createComponent(ControlPanelComponent);
    fixture.detectChanges();
  });

  afterEach(() => view?.destroy());

  it('shows the values of the new root node, not those of the previous query', fakeAsync(() => {
    parse('<fetch top="77" distinct="true" aggregate="true" page="3">\n  <entity name="account" />\n</fetch>');
    expect(formValues()).toEqual({ top: '77', page: '3', distinct: true, aggregate: true });

    parse('<fetch>\n  <entity name="account" />\n</fetch>');
    expect(formValues()).toEqual({ top: '', page: '', distinct: false, aggregate: false });

    const inputs: HTMLInputElement[] = Array.from(fixture.nativeElement.querySelectorAll('input[type="number"]'));
    expect(inputs.map(input => input.value)).toEqual(['', '', '']);

    fixture.destroy();
    flush();
  }));

  describe('Advanced Options of the Fetch form', () => {
    const query = (attributes: string) => `<fetch ${attributes}>\n  <entity name="account" />\n</fetch>`;
    const opened = () => (fixture.nativeElement as HTMLElement).querySelector('hlm-accordion-item')
      .querySelector('hlm-accordion-trigger button').getAttribute('aria-expanded');

    for (const [name, attributes] of [
      ['a paging cookie', 'paging-cookie="abc"'],
      ['a data source', 'datasource="retained"'],
      ['useraworderby', 'useraworderby="true"']
    ]) {
      it(`is open when the query has ${name}`, fakeAsync(() => {
        parse(query(attributes));

        expect(rootForm().advancedOpened).toBeTrue();
        expect(opened()).toBe('true');
        fixture.destroy();
        flush();
      }));
    }

    it('is closed without a value there, and stays as it was when a value is cleared', fakeAsync(() => {
      parse(query('top="5" latematerialize="true"'));
      expect(rootForm().advancedOpened).toBeFalse();
      expect(opened()).toBe('false');

      parse(query('datasource="bin"'));
      expect(opened()).toBe('true');
      rootForm().dataSourceFormControl.setValue('');
      fixture.detectChanges();
      expect(opened()).toBe('true');
      fixture.destroy();
      flush();
    }));

    it('sorts choices by number: XML, form and XML again', fakeAsync(() => {
      const nodeTree = TestBed.inject(NodeTreeService);
      const render = () => {
        TestBed.inject(QueryRenderService).renderXmlRequest();
        tick(50);
        return nodeTree.xmlRequest$.value;
      };

      parse(query('useraworderby="true"'));
      expect(rootForm().useRawOrderByFormControl.value).toBeTrue();
      expect(render()).toContain('useraworderby="true"');

      rootForm().useRawOrderByFormControl.setValue(false);
      expect(render()).not.toContain('useraworderby');

      rootForm().useRawOrderByFormControl.setValue(true);
      expect(render()).toContain('useraworderby="true"');
      fixture.destroy();
      flush();
    }));
  });

  it('keeps the same form while the selected root node stays the same', fakeAsync(() => {
    parse('<fetch top="5">\n  <entity name="account" />\n</fetch>');
    const before = rootForm();

    fixture.detectChanges();

    expect(rootForm()).toBe(before);
    fixture.destroy();
    flush();
  }));
});

describe('ControlPanelComponent opens the form of the node that Parse selects (PER-151)', () => {
  let fixture: ComponentFixture<ControlPanelComponent>;
  let nodeTreeService: NodeTreeService;
  let view: EditorView;

  const query = [
    '<fetch top="5">',
    '  <entity name="account">',
    '    <attribute name="name" />',
    '    <order attribute="name" descending="true" />',
    '    <link-entity name="contact" from="parentcustomerid" to="accountid" link-type="outer" alias="c">',
    '      <all-attributes />',
    '    </link-entity>',
    '    <filter type="or">',
    '      <condition attribute="statecode" operator="eq" value="0" />',
    '      <condition attribute="name" operator="in">',
    '        <value>a</value>',
    '        <value>b</value>',
    '      </condition>',
    '      <condition attribute="createdon" operator="between">',
    '        <value>2026-01-01</value>',
    '        <value>2026-12-31</value>',
    '      </condition>',
    '      <condition attribute="name" operator="not-null" />',
    '    </filter>',
    '  </entity>',
    '</fetch>',
  ].join('\n');

  function parse(text: string): void {
    view?.destroy();
    view = new EditorView({ state: EditorState.create({ doc: text, extensions: [xml()] }) });
    expect(TestBed.inject(XmlParseService).parseXmlManually(view).success).toBeTrue();
    tick(50);
    fixture.detectChanges();
  }

  const nodesOfTree = (): QueryNode[] => [...nodeTreeService.getNodeTree().value];

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ControlPanelComponent],
      providers: [...provideQueryBuilderTesting()]
    });
    nodeTreeService = TestBed.inject(NodeTreeService);
    TestBed.inject(QueryRenderService);
    fixture = TestBed.createComponent(ControlPanelComponent);
    fixture.detectChanges();
  });

  afterEach(() => view?.destroy());

  it('does not change the query when the form of any kind of node opens by itself', fakeAsync(() => {
    parse(query);
    const canonical = renderFetchXml(nodeTreeService.getNodeTree().value.root);
    const tags = new Set<string>();

    for (let index = 0; index < nodesOfTree().length; index++) {
      const node = nodesOfTree()[index];
      tags.add(node.tagName);
      nodeTreeService.selectedNode$ = node;
      fixture.detectChanges();

      parse(canonical);
      tick(200);
      fixture.detectChanges();
      tick(200);

      const reselected = nodesOfTree()[index];
      let selected: QueryNode;
      nodeTreeService.selectedNode$.subscribe(current => selected = current).unsubscribe();
      expect(selected).toBe(reselected);
      expect(selected.tagName).toBe(node.tagName);
      expect(renderFetchXml(nodeTreeService.getNodeTree().value.root)).withContext(`the form of <${node.tagName}> #${index}`).toBe(canonical);
      expect(nodeTreeService.xmlRequest$.value).withContext(`the editor text after <${node.tagName}> #${index}`).toBe(canonical);
    }

    expect([...tags].sort()).toEqual(['all-attributes', 'attribute', 'condition', 'entity', 'fetch', 'filter', 'link-entity', 'order', 'value']);
    fixture.destroy();
    flush();
  }));
});
