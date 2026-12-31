import { TestBed, fakeAsync, flush, flushMicrotasks, tick } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { Observable, Subject, Subscription, map, of } from 'rxjs';
import { SessionStore } from 'src/app/services/session-store';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { AttributeData } from '../../../models/constants/attribute-data';
import { AttributeEntityService } from '../../../services/entity-services/attribute-entity.service';
import { EntityEntityService } from '../../../services/entity-services/entity-entity.service';
import { provideQueryBuilderTesting } from '../../../services/query-builder-test-providers';
import { QueryChecksService } from '../../../services/query-checks.service';
import { XmlParseService } from '../../../services/xml-parsing-services/xml-parse.service';
import { QueryStore } from '../../../store/query-store';
import {
  ColumnListSource, ColumnLists, EntityColumnsNote, columnListSourceOf, columnUsageOf as usageIn, countMissingColumns,
  countNodesWithMissingColumns as countIn, entityColumnsNote$, entityColumnsNoteText
} from './entity-columns-note';
import { TestNode, TestQuery, testQuery } from '../../../services/query-testing';

const tree = () => TestBed.inject(QueryStore).state.tree;
const columnUsageOf = (entity: TestNode) => usageIn(tree(), entity.id);
const countNodesWithMissingColumns = (entity: TestNode, lists: ColumnLists) => countIn(tree(), entity.id, lists);

const column = (logicalName: string): AttributeModel => ({ logicalName, displayName: '', attributeType: 'String' });
const COLUMNS: { [entity: string]: string[] } = {
  account: ['accountid', 'name', 'revenue', 'primarycontactid'],
  contact: ['contactid', 'fullname', 'name'],
};
const listOf = (entity: string) => (COLUMNS[entity] ?? []).map(column);
const lists = (columns: string, joinColumns = columns): ColumnLists => ({ columns: listOf(columns), joinColumns: listOf(joinColumns) });

describe('Note about columns an entity does not have', () => {
  let nodeTree: TestQuery;
  let parseService: XmlParseService;
  let view: EditorView;
  let subscriptions: Subscription[];
  /** The loads the note makes itself; the validators of the nodes make their own. */
  let columnLoads: string[];
  let joinLoads: string[];
  let changes$: Subject<void>;
  /** What each entity answers; replaced per test to hold or fail a load. */
  let columnAnswer: (entity: string) => Observable<AttributeModel[]>;
  let joinAnswer: (entity: string) => Observable<AttributeModel[]>;

  function parse(text: string): void {
    view?.destroy();
    view = new EditorView({ state: EditorState.create({ doc: text, extensions: [xml()] }) });
    expect(parseService.parseXmlManually(view).success).toBe(true);
  }

  const nodes = (tagName: string) => nodeTree.nodes().filter(node => node.tagName === tagName);
  const first = (tagName: string): TestNode => nodes(tagName)[0];
  const query = (inner: string, name = 'account') => `<fetch><entity name="${name}">${inner}</entity></fetch>`;
  const link = (attributes: string, inner = '') => `<link-entity name="contact" from="contactid" ${attributes}>${inner}</link-entity>`;
  const condition = (attributes: string) => `<condition ${attributes} operator="eq" value="x"/>`;

  /** The last value of the note of a node, and every value it went through. */
  function watch(node: TestNode): { value: () => EntityColumnsNote | null; seen: (EntityColumnsNote | null)[] } {
    const seen: (EntityColumnsNote | null)[] = [];
    const source: ColumnListSource = {
      loadColumns: entity => { columnLoads.push(entity); return columnAnswer(entity); },
      loadJoinColumns: entity => { joinLoads.push(entity); return joinAnswer(entity); },
      retryOn$: changes$
    };
    const name$ = TestBed.inject(QueryChecksService).entityName$(node.id);
    subscriptions.push(entityColumnsNote$(node.id, TestBed.inject(QueryStore), name$, source).subscribe(value => seen.push(value)));
    return { value: () => seen[seen.length - 1], seen };
  }

  beforeEach(() => {
    columnLoads = [];
    joinLoads = [];
    subscriptions = [];
    changes$ = new Subject<void>();
    columnAnswer = entity => of(listOf(entity));
    joinAnswer = entity => of(listOf(entity));
    const attributeService = {
      changes$: new Subject<void>(),
      hasActiveEnvironment: true,
      getAttributes: (entity: string) => columnAnswer(entity),
      getColumns: (entity: string) => columnAnswer(entity).pipe(map(columns => ({ offered: columns, readable: columns }))),
      getJoinAttributes: (entity: string) => joinAnswer(entity),
      getJoinColumns: (entity: string) => joinAnswer(entity).pipe(map(usable => ({ usable, unsupported: [] }))),
    };
    const entityService = {
      changes$: new Subject<void>(),
      hasActiveEnvironment: true,
      getEntities: () => of(Object.keys(COLUMNS).map(logicalName => ({ logicalName }))),
    };
    TestBed.configureTestingModule({
      providers: [
        ...provideQueryBuilderTesting(),
        { provide: AttributeEntityService, useValue: attributeService },
        { provide: EntityEntityService, useValue: entityService },
      ]
    });
    nodeTree = testQuery();
    parseService = TestBed.inject(XmlParseService);
  });

  afterEach(() => {
    subscriptions.forEach(subscription => subscription.unsubscribe());
    view?.destroy();
  });

  describe('counting the nodes', () => {
    const count = (node: TestNode, columns = lists('account')) => countNodesWithMissingColumns(node, columns);

    it('counts an attribute, an order, a condition and the To of a link under the entity', () => {
      parse(query(`<attribute name="nope"/><order attribute="nope"/><filter>${condition('attribute="nope"')}</filter>${link('to="nope"')}`));

      expect(count(first('entity'))).toBe(4);
    });

    it('counts nothing when every column is there', () => {
      parse(query(`<attribute name="name"/><order attribute="revenue"/><filter>${condition('attribute="name"')}</filter>${link('to="primarycontactid"')}`));

      expect(count(first('entity'))).toBe(0);
    });

    it('counts a condition of a nested filter', () => {
      parse(query(`<filter><filter type="or">${condition('attribute="nope"')}</filter></filter>`));

      expect(count(first('entity'))).toBe(1);
    });

    it('counts a link put under a filter for the entity above the filter', () => {
      parse(query(`<filter type="and">${link('to="nope"')}</filter>`));
      const [filter] = nodes('filter');
      expect(filter.next!.nodeName).toBe('Link Entity');
      expect(filter.next!.parent!.parent).toBe(first('entity'));

      expect(count(first('entity'))).toBe(1);
    });

    it('counts a node, not a column: the same column used twice is two nodes', () => {
      parse(query(`<attribute name="nope"/><attribute name="nope"/>`));

      expect(count(first('entity'))).toBe(2);
    });

    it('does not count an empty column', () => {
      parse(query(`<attribute name=""/><order attribute=""/><filter>${condition('attribute=""')}</filter>${link('to=""')}`));

      expect(count(first('entity'))).toBe(0);
    });

    it('counts the nodes under a link for the link, not for the entity above it', () => {
      parse(query(link('to="primarycontactid"', `<attribute name="nope"/><order attribute="nope"/>`)));
      const [account, contact] = nodes('entity').concat(nodes('link-entity'));

      expect(count(account)).toBe(0);
      expect(count(contact, lists('contact'))).toBe(2);
    });

    it('counts the To of a link for the entity it hangs under, against the join columns of that entity', () => {
      parse(query(link('to="fullname"')));

      expect(count(first('entity'), lists('account'))).toBe(1);
      expect(count(first('entity'), lists('contact'))).toBe(0);
    });

    it('counts a column that only one of two entities has for the entity that owns the node', () => {
      // `name` is a column of both; `fullname` only of contact
      parse(query(`<attribute name="fullname"/>${link('to="primarycontactid"', `<attribute name="fullname"/>`)}`));
      const [account, contact] = [first('entity'), first('link-entity')];

      expect(count(account, lists('account'))).toBe(1);
      expect(count(contact, lists('contact'))).toBe(0);
    });

    it('counts a condition with entityname for the link it names, not for the entity it stands under', () => {
      parse(query(`<filter>${condition('attribute="nope" entityname="c"')}</filter>${link('to="primarycontactid" alias="c"')}`));

      expect(count(first('entity'))).toBe(0);
      expect(count(first('link-entity'), lists('contact'))).toBe(1);
    });

    it('counts a condition with the name of the main entity as entityname for the main entity', () => {
      parse(query(link('to="primarycontactid"', `<filter>${condition('attribute="nope" entityname="account"')}</filter>`)));

      expect(count(first('entity'))).toBe(1);
      expect(count(first('link-entity'), lists('contact'))).toBe(0);
    });

    it('keeps two links to the same table apart', () => {
      parse(query(
        `<filter>${condition('attribute="nope" entityname="first"')}${condition('attribute="nope" entityname="second"')}${condition('attribute="nope" entityname="second"')}</filter>` +
        link('to="primarycontactid" alias="first"') + link('to="primarycontactid" alias="second"')));
      const [firstLink, secondLink] = nodes('link-entity');

      expect(count(firstLink, lists('contact'))).toBe(1);
      expect(count(secondLink, lists('contact'))).toBe(2);
      expect(count(first('entity'))).toBe(0);
    });

    it('does not count a column whose entityname nothing answers to', () => {
      parse(query(`<filter>${condition('attribute="nope" entityname="ghost"')}</filter>`));

      expect(count(first('entity'))).toBe(0);
    });

    it('does not count the nodes of a list that is unknown', () => {
      parse(query(`<attribute name="nope"/>${link('to="nope"')}`));

      expect(countNodesWithMissingColumns(first('entity'), { columns: null, joinColumns: listOf('account') })).toBe(1);
      expect(countNodesWithMissingColumns(first('entity'), { columns: listOf('account'), joinColumns: null })).toBe(1);
      expect(countNodesWithMissingColumns(first('entity'), { columns: null, joinColumns: null })).toBe(0);
    });

    it('compares the names exactly, as the validators do', () => {
      parse(query(`<attribute name="Name"/>`));

      expect(count(first('entity'))).toBe(1);
    });

    it('lists the columns by the list they come from', () => {
      parse(query(`<attribute name="a"/><order attribute="b"/>${link('to="c"')}`));

      expect(columnUsageOf(first('entity'))).toEqual({ columns: ['b', 'a'], joinColumns: ['c'] });
      expect(countMissingColumns({ columns: ['a', 'name'], joinColumns: ['c'] }, lists('account'))).toBe(2);
    });
  });

  describe('a join column that a join does not support (PER-153)', () => {
    it('is a column of the entity: the note does not count it, because the field says why it is wrong', () => {
      const service = {
        changes$: new Subject<void>(),
        getColumns: () => of({ offered: [], readable: [] }),
        getJoinColumns: () => of({ usable: [column('contactid')], unsupported: [column('entityimage')] })
      } as unknown as AttributeEntityService;
      let joinColumns: AttributeModel[] = [];
      columnListSourceOf(service).loadJoinColumns('contact').subscribe(list => joinColumns = list);

      expect(joinColumns.map(item => item.logicalName)).toEqual(['contactid', 'entityimage']);
      expect(countMissingColumns({ columns: [], joinColumns: ['entityimage', 'nope'] }, { columns: null, joinColumns })).toBe(1);
    });
  });

  describe('the text', () => {
    it('says one node in the singular', () => {
      expect(entityColumnsNoteText({ count: 1, entityName: 'contact' }))
        .toBe('1 node uses a column that contact does not have. It is marked as an error in the tree.');
    });

    it('says several nodes in the plural', () => {
      expect(entityColumnsNoteText({ count: 3, entityName: 'contact' }))
        .toBe('3 nodes use columns that contact does not have. They are marked as errors in the tree.');
    });
  });

  describe('the stream', () => {
    const queryOfThree = query(`<attribute name="nope"/><order attribute="nope"/><filter>${condition('attribute="nope"')}</filter>`);

    it('says the count of the nodes that use missing columns, at once when the lists are there', fakeAsync(() => {
      parse(queryOfThree);
      const note = watch(first('entity'));
      tick(150);

      expect(note.value()).toEqual({ count: 3, entityName: 'account' });
      flush();
    }));

    it('says nothing when nothing is missing', fakeAsync(() => {
      parse(query(`<attribute name="name"/>`));
      const note = watch(first('entity'));
      tick(150);

      expect(note.value()).toBeNull();
      flush();
    }));

    it('says nothing while the entity name is not valid', fakeAsync(() => {
      parse(query(`<attribute name="nope"/>`, 'ghost'));
      const note = watch(first('entity'));
      tick(150);

      expect(note.value()).toBeNull();
      expect(columnLoads).toEqual([]);
      flush();
    }));

    it('says nothing while the list of columns is on its way, then says the final number once', fakeAsync(() => {
      const columns$ = new Subject<AttributeModel[]>();
      columnAnswer = () => columns$;
      parse(queryOfThree);
      const note = watch(first('entity'));
      tick(150);
      expect(note.value()).toBeNull();

      columns$.next(listOf('account'));
      tick(150);

      expect(note.seen.filter(Boolean)).toEqual([{ count: 3, entityName: 'account' }]);
      flush();
    }));

    it('does not ask for the join columns while no link has a To', fakeAsync(() => {
      parse(queryOfThree);
      watch(first('entity'));
      tick(150);

      expect(joinLoads).toEqual([]);
      flush();
    }));

    it('asks for the join columns when a link has a To', fakeAsync(() => {
      parse(query(link('to="nope"')));
      const note = watch(first('entity'));
      tick(150);

      expect(columnLoads).toEqual([]);
      expect(joinLoads).toEqual(['account']);
      expect(note.value()).toEqual({ count: 1, entityName: 'account' });
      flush();
    }));

    it('counts the nodes of the list that has arrived while the other one is still on its way', fakeAsync(() => {
      const joinColumns$ = new Subject<AttributeModel[]>();
      joinAnswer = () => joinColumns$;
      parse(query(`<attribute name="nope"/>${link('to="nope"')}`));
      const note = watch(first('entity'));
      tick(150);
      expect(note.value()).toBeNull();

      joinColumns$.next(listOf('account'));
      tick(150);

      expect(note.value()).toEqual({ count: 2, entityName: 'account' });
      flush();
    }));

    it('leaves the nodes of a list that failed to load out, and counts them once a retry works', fakeAsync(() => {
      let fail = true;
      joinAnswer = entity => new Observable<AttributeModel[]>(subscriber => {
        if (fail) {
          subscriber.error(new Error('offline'));
        } else {
          subscriber.next(listOf(entity));
          subscriber.complete();
        }
      });
      vi.spyOn(console, 'error').mockReturnValue(undefined);
      parse(query(`<attribute name="nope"/>${link('to="nope"')}`));
      const note = watch(first('entity'));
      tick(150);
      expect(note.value()).toEqual({ count: 1, entityName: 'account' });

      fail = false;
      changes$.next();
      tick(150);

      expect(note.value()).toEqual({ count: 2, entityName: 'account' });
      flush();
    }));

    it('treats an empty list as unknown', fakeAsync(() => {
      columnAnswer = () => of([]);
      parse(queryOfThree);
      const note = watch(first('entity'));
      tick(150);

      expect(note.value()).toBeNull();
      flush();
    }));

    it('drops the note at once when the entity is changed, and never shows the new name with the old count', fakeAsync(() => {
      parse(queryOfThree);
      const note = watch(first('entity'));
      tick(150);
      expect(note.value()).toEqual({ count: 3, entityName: 'account' });
      const before = note.seen.length;

      first('entity').setAttribute(AttributeData.Entity.Name, 'contact');
      tick(150);

      // A list that is already known says the new number in the same turn
      expect(note.seen.slice(before)).toEqual([null, { count: 3, entityName: 'contact' }]);
      flush();
    }));

    it('says nothing for the new entity until its list arrives', fakeAsync(() => {
      const contact$ = new Subject<AttributeModel[]>();
      columnAnswer = entity => entity === 'contact' ? contact$ : of(listOf(entity));
      parse(queryOfThree);
      const note = watch(first('entity'));
      tick(150);

      first('entity').setAttribute(AttributeData.Entity.Name, 'contact');
      tick(150);
      expect(note.value()).toBeNull();

      contact$.next(listOf('contact'));
      tick(150);
      expect(note.value()).toEqual({ count: 3, entityName: 'contact' });
      flush();
    }));

    it('counts nothing for the entity it was changed back to', fakeAsync(() => {
      parse(query(`<attribute name="revenue"/>`));
      const note = watch(first('entity'));
      tick(150);
      expect(note.value()).toBeNull();

      first('entity').setAttribute(AttributeData.Entity.Name, 'contact');
      tick(150);
      expect(note.value()).toEqual({ count: 1, entityName: 'contact' });

      first('entity').setAttribute(AttributeData.Entity.Name, 'account');
      tick(150);
      expect(note.value()).toBeNull();
      flush();
    }));

    it('keeps the old text for a moment when a node is deleted, then changes once', fakeAsync(() => {
      parse(queryOfThree);
      const note = watch(first('entity'));
      tick(150);
      const before = note.seen.length;

      nodeTree.removeNode(first('order'));
      tick(100);
      expect(note.value()).toEqual({ count: 3, entityName: 'account' });
      tick(60);

      expect(note.seen.slice(before)).toEqual([{ count: 2, entityName: 'account' }]);
      flush();
    }));

    it('does not run the number while a column is typed', fakeAsync(() => {
      parse(query(`<attribute name="name"/>`));
      const note = watch(first('entity'));
      tick(150);
      const before = note.seen.length;
      const attribute = first('attribute');

      for (const text of ['n', 'no', 'nop', 'nope']) {
        attribute.setAttribute(AttributeData.Attribute.Name, text);
        tick(50);
      }
      tick(150);

      expect(note.seen.slice(before)).toEqual([{ count: 1, entityName: 'account' }]);
      flush();
    }));

    it('goes at once when the last column is removed', fakeAsync(() => {
      parse(query(`<attribute name="nope"/>`));
      const note = watch(first('entity'));
      tick(150);
      expect(note.value()).not.toBeNull();

      nodeTree.removeNode(first('attribute'));
      // No time passes: the change of the query is only read, in a microtask
      flushMicrotasks();

      expect(note.value()).toBeNull();
      flush();
    }));

    it('counts the nodes of a tree that Parse made', fakeAsync(() => {
      parse(query(`<attribute name="nope"/>`));
      parse(query(`<attribute name="nope"/><attribute name="nope"/>`));
      const note = watch(first('entity'));
      tick(150);

      expect(note.value()).toEqual({ count: 2, entityName: 'account' });
      flush();
    }));
  });
});

describe('Requests of the note about columns', () => {
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [...provideQueryBuilderTesting()] });
    TestBed.inject(SessionStore).setEnvironment({ url: 'https://example.test', apiUrl: 'https://example.test', friendlyName: 'Test', urlName: 'test' });
    httpMock = TestBed.inject(HttpTestingController);
  });

  it('asks for no list that the validators of the nodes already ask for', fakeAsync(() => {
    const nodeTree = testQuery();
    const view = new EditorView({ state: EditorState.create({
      doc: '<fetch><entity name="account"><attribute name="nope"/><order attribute="nope"/></entity></fetch>', extensions: [xml()] }) });
    TestBed.inject(XmlParseService).parseXmlManually(view);
    const account = nodeTree.nodes().find(node => node.tagName === 'entity');
    const checks = TestBed.inject(QueryChecksService);
    const attributeRequests = () => httpMock.match(request => request.url.includes('/Attributes?'));

    httpMock.match(request => request.url.includes('EntityDefinitions?')).forEach(request => request.flush({ value: [{ LogicalName: 'account' }] }));
    checks.current();
    tick(200);
    // The validators ask once for both nodes
    expect(attributeRequests().length).toBe(1);

    const note = entityColumnsNote$(account!.id, TestBed.inject(QueryStore), checks.entityName$(account!.id), columnListSourceOf(TestBed.inject(AttributeEntityService)))
      .subscribe();
    tick(200);

    expect(attributeRequests().length).toBe(0);

    note.unsubscribe();
    view.destroy();
    flush();
  }));
});
