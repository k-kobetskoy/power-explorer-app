import { TestBed, fakeAsync, flush } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { xml } from '@codemirror/lang-xml';
import { Observable, Subject, Subscription, map, of, startWith, throwError } from 'rxjs';
import { AttributeModel } from 'src/app/models/incoming/attrubute/attribute-model';
import { AttributeData } from '../../../models/constants/attribute-data';
import { AttributeEntityService } from '../../../services/entity-services/attribute-entity.service';
import { EntityEntityService } from '../../../services/entity-services/entity-entity.service';
import { provideQueryBuilderTesting } from '../../../services/query-builder-test-providers';
import { QueryChecksService } from '../../../services/query-checks.service';
import { XmlParseService } from '../../../services/xml-parsing-services/xml-parse.service';
import { QueryStore } from '../../../store/query-store';
import { ColumnChoices, ColumnGroup, columnChoices$, visibleColumns } from './column-choices';
import { TestNode, TestQuery, testQuery } from '../../../services/query-testing';

const COLUMNS: { [entity: string]: AttributeModel[] } = {
  account: [
    { logicalName: 'name', displayName: 'Account Name', attributeType: 'String' },
    { logicalName: 'accountnumber', displayName: 'Account Number', attributeType: 'String' },
    { logicalName: 'revenue', displayName: 'Revenue', attributeType: 'Money' }
  ],
  contact: [
    { logicalName: 'fullname', displayName: 'Full Name', attributeType: 'String' },
    { logicalName: 'firstname', displayName: 'First Name', attributeType: 'String' },
    { logicalName: 'annualincome', displayName: 'Annual Income', attributeType: 'Money' }
  ],
  systemuser: [{ logicalName: 'fullname', displayName: 'Full Name', attributeType: 'String' }]
};

describe('columnChoices$ (PER-173)', () => {
  let nodeTree: TestQuery;
  let parseService: XmlParseService;
  let view: EditorView;
  let subscriptions: Subscription[];
  let changes$: Subject<void>;
  let contactFails: boolean;

  function parse(text: string): void {
    view?.destroy();
    view = new EditorView({ state: EditorState.create({ doc: text, extensions: [xml()] }) });
    expect(parseService.parseXmlManually(view).success).toBe(true);
  }

  const condition = (): TestNode => nodeTree.nodes().find(node => node.tagName === 'condition')!;

  function choicesOf(type = 'String', column = 'name'): () => ColumnChoices {
    let choices: ColumnChoices;
    const load = TestBed.inject(AttributeEntityService).getAttributes.bind(TestBed.inject(AttributeEntityService));
    const stream: Observable<ColumnChoices> = columnChoices$(TestBed.inject(QueryChecksService), TestBed.inject(QueryStore).tree$, condition().id, column, type, load, changes$);
    subscriptions.push(stream.subscribe(value => choices = value));
    return () => choices;
  }

  const query = (links: string) =>
    `<fetch><entity name="account"><attribute name="name"/><filter><condition attribute="name" operator="eq" valueof=""/></filter>${links}</entity></fetch>`;
  const contactLink = (alias: string) =>
    `<link-entity name="contact" from="contactid" to="primarycontactid"${alias ? ` alias="${alias}"` : ''}><attribute name="fullname"/></link-entity>`;

  beforeEach(() => {
    subscriptions = [];
    changes$ = new Subject<void>();
    contactFails = false;
    const attributeService = {
      changes$,
      hasActiveEnvironment: true,
      getAttributes: (entity: string) => entity === 'contact' && contactFails
        ? throwError(() => new Error('offline'))
        : of(COLUMNS[entity] ?? []),
      getColumns: (entity: string) => attributeService.getAttributes(entity).pipe(map(columns => ({ offered: columns, readable: columns }))),
      getHierarchyKeys: () => of([]),
      getJoinAttributes: () => of([]),
      getJoinColumns: () => of({ usable: [], unsupported: [] }),
    };
    const entityService = {
      changes$,
      hasActiveEnvironment: true,
      getEntities: () => changes$.pipe(startWith(undefined), map(() => Object.keys(COLUMNS).map(logicalName => ({ logicalName })))),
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

  it('offers the other columns of the same type of its own table, then those of a link-entity with an alias', fakeAsync(() => {
    parse(query(contactLink('pc')));
    const choices = choicesOf();
    flush();

    const [own, linked] = choices().groups;
    expect(own.heading).toBe('account');
    expect(own.columns.map(column => column.logicalName)).toEqual(['accountnumber']);
    expect(linked.heading).toBe('pc · contact');
    expect(linked.prefix).toBe('pc.');
    expect(linked.columns.map(column => column.logicalName)).toEqual(['firstname', 'fullname']);
    expect(choices().withoutAlias).toEqual([]);
  }));

  it('does not offer a matchfirstrowusingcrossapply link or a link inside it', fakeAsync(() => {
    const nested = '<link-entity name="contact" from="contactid" to="contactid" alias="nested"/>';
    parse(query(contactLink('pc').replace('alias="pc">', 'alias="pc" link-type="matchfirstrowusingcrossapply">')
      .replace('<attribute name="fullname"/>', nested)));
    const choices = choicesOf();
    flush();

    expect(choices().groups.map(group => group.heading)).toEqual(['account']);
  }));

  for (const [entityName, headings] of [['u', ['u · contact', 'account (main entity)', 'w · contact']], ['', ['account']]] as const) {
    it(`offers the links of a subquery ${entityName ? 'when' : 'only when'} entityname names one of them: "${entityName}"`, fakeAsync(() => {
      const nested = (alias: string) => `<link-entity name="contact" from="contactid" to="contactid" alias="${alias}"/>`;
      parse(`<fetch><entity name="account"><attribute name="name"/><filter><condition${entityName && ` entityname="${entityName}"`} attribute="name" operator="eq" valueof=""/></filter>`
        + `<link-entity name="contact" from="contactid" to="primarycontactid" alias="c" link-type="exists">${nested('u')}${nested('w')}</link-entity></entity></fetch>`);
      const choices = choicesOf('String', entityName ? 'fullname' : 'name');
      flush();

      expect(choices().groups.map(group => group.heading)).toEqual(headings);
    }));
  }

  it('offers the main entity by its table name when the condition reads a link-entity', fakeAsync(() => {
    parse(`<fetch><entity name="account"><attribute name="name"/><filter><condition entityname="pc" attribute="fullname" operator="eq" valueof=""/></filter>${contactLink('pc')}</entity></fetch>`);
    const choices = choicesOf('String', 'fullname');
    flush();

    expect(choices().groups.map(group => [group.heading, group.prefix, group.columns.map(column => column.logicalName)])).toEqual([
      ['pc · contact', '', ['firstname']],
      ['account (main entity)', 'account.', ['accountnumber', 'name']]
    ]);
  }));

  it('follows the type of the column', fakeAsync(() => {
    parse(query(contactLink('pc')));
    const choices = choicesOf('Money', 'revenue');
    flush();

    expect(choices().groups.map(group => group.columns.map(column => column.logicalName))).toEqual([[], ['annualincome']]);
  }));

  it('lists a link-entity without an alias apart: its columns cannot be named', fakeAsync(() => {
    parse(query(contactLink('')));
    const choices = choicesOf();
    flush();

    expect(choices().groups.length).toBe(1);
    expect(choices().withoutAlias).toEqual(['contact']);
  }));

  for (const [type, alias, headings, withoutAlias] of [
    ['inner', 'pc', ['w · contact', 'account (main entity)', 'pc · contact'], []],
    ['inner', '', ['w · contact', 'account (main entity)'], ['contact']],
    ['any', 'pc', ['w · contact', 'account (main entity)'], []],
    ['any', '', ['w · contact', 'account (main entity)'], []]
  ] as const) {
    it(`offers a link around the condition only when its alias works there: type ${type}, alias "${alias}"`, fakeAsync(() => {
      const nested = '<link-entity name="contact" from="contactid" to="contactid" alias="w">'
        + '<filter><condition attribute="fullname" operator="eq" valueof=""/></filter></link-entity>';
      parse(`<fetch><entity name="account">${contactLink(alias)
        .replace('<attribute name="fullname"/>', nested)
        .replace('to="primarycontactid"', `to="primarycontactid" link-type="${type}"`)}</entity></fetch>`);
      const choices = choicesOf('String', 'fullname');
      flush();

      expect(choices().groups.map(group => group.heading)).toEqual(headings);
      expect(choices().withoutAlias).toEqual(withoutAlias);
    }));
  }

  it('says that the columns of a table did not load, and loads them again when asked', fakeAsync(() => {
    contactFails = true;
    parse(query(contactLink('pc')));
    const choices = choicesOf();
    flush();
    expect(choices().groups[1].state.status).toBe('failed');
    expect(choices().groups[0].state.status).toBe('ready');

    contactFails = false;
    changes$.next();
    flush();

    expect(choices().groups[1].state.status).toBe('ready');
  }));

  it('follows an alias that is added', fakeAsync(() => {
    parse(query(contactLink('')));
    const choices = choicesOf();
    flush();
    expect(choices().groups.length).toBe(1);

    nodeTree.nodes().find(node => node.tagName === 'link-entity')!.setAttribute(AttributeData.Link.Alias, 'pc');
    flush();

    expect(choices().groups.length).toBe(2);
  }));
});

describe('visibleColumns', () => {
  const column = (logicalName: string, displayName = ''): AttributeModel => ({ logicalName, displayName, attributeType: 'String' });
  const group = (prefix: string, columns: AttributeModel[]): ColumnGroup =>
    ({ alias: prefix.replace('.', ''), table: 't', prefix, heading: 't', state: { status: 'ready', columns }, columns });
  const names = (columns: AttributeModel[]) => columns.map(item => item.logicalName);

  const own = group('', [column('accountnumber', 'Number'), column('name', 'Account Name')]);
  const linked = group('pc.', [column('firstname', 'First Name'), column('fullname', 'Full Name')]);

  it('shows every column while the user is not typing', () => {
    expect(names(visibleColumns(own, { text: 'name', typing: false }))).toEqual(['accountnumber', 'name']);
  });

  it('filters by logical name and by display name when the user types', () => {
    expect(names(visibleColumns(own, { text: 'acc', typing: true }))).toEqual(['accountnumber', 'name']);
    expect(names(visibleColumns(own, { text: 'numb', typing: true }))).toEqual(['accountnumber']);
  });

  it('takes the text after the alias as the filter of the group of that alias, and hides the other groups', () => {
    expect(names(visibleColumns(linked, { text: 'pc.', typing: true }))).toEqual(['firstname', 'fullname']);
    expect(names(visibleColumns(linked, { text: 'pc.full', typing: true }))).toEqual(['fullname']);
    expect(names(visibleColumns(own, { text: 'pc.', typing: true }))).toEqual([]);
  });
});
