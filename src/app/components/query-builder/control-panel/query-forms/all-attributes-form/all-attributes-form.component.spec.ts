import { ComponentFixture, TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { ControlPanelComponent } from '../../control-panel.component';
import { LinkAttributeData } from '../../../models/constants/attribute-data';
import { provideQueryBuilderTesting } from '../../../services/query-builder-test-providers';
import { XmlParseService } from '../../../services/xml-parsing-services/xml-parse.service';
import { TestNode, TestQuery, testQuery } from '../../../services/query-testing';

describe('AllAttributesFormComponent (PER-197)', () => {
  const NOTE = 'Returns all columns of this entity.';
  const ERROR = `All Attributes is not allowed here: the link to 'contact' only filters the parent rows. Delete this node.`;

  let fixture: ComponentFixture<ControlPanelComponent>;
  let nodeTree: TestQuery;
  let view: EditorView;

  const query = (linkType: string) => `<fetch><entity name="account"><attribute name="name" />` +
    `<link-entity name="contact" from="parentcustomerid" to="accountid" link-type="${linkType}"><all-attributes /></link-entity>` +
    `</entity></fetch>`;

  const nodes = (): TestNode[] => nodeTree.nodes();
  const text = () => (fixture.nativeElement as HTMLElement).textContent.replace(/\s+/g, ' ').trim();

  function openAllAttributes(linkType: string): TestNode {
    view?.destroy();
    view = new EditorView({ state: EditorState.create({ doc: query(linkType), extensions: [xml()] }) });
    expect(TestBed.inject(XmlParseService).parseXmlManually(view).success).toBe(true);
    tick(50);
    const node = nodes().find(candidate => candidate.tagName === 'all-attributes');
    nodeTree.selectedNode = node!;
    fixture.detectChanges();
    return node!;
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ControlPanelComponent],
      providers: [...provideQueryBuilderTesting()]
    });
    nodeTree = testQuery();
    fixture = TestBed.createComponent(ControlPanelComponent);
    fixture.detectChanges();
  });

  afterEach(() => view?.destroy());

  it('says what the node does when it has no error', fakeAsync(() => {
    openAllAttributes('inner');

    expect(fixture.nativeElement.querySelector('app-all-attributes-form')).not.toBeNull();
    expect(text()).toBe(NOTE);
    fixture.destroy();
    flush();
  }));

  it('shows the error of the node instead of the note', fakeAsync(() => {
    openAllAttributes('any');

    expect(text()).toBe(ERROR);
    expect(text()).not.toContain(NOTE);
    fixture.destroy();
    flush();
  }));

  it('follows the error: it goes away and comes back with the type of the link above', fakeAsync(() => {
    const node = openAllAttributes('any');
    const link = node.parent;
    expect(text()).toBe(ERROR);

    link!.setAttribute(LinkAttributeData.Type, 'inner');
    tick(50);
    fixture.detectChanges();
    expect(text()).toBe(NOTE);

    link!.setAttribute(LinkAttributeData.Type, 'not all');
    tick(50);
    fixture.detectChanges();
    expect(text()).toBe(ERROR);
    fixture.destroy();
    flush();
  }));

});
