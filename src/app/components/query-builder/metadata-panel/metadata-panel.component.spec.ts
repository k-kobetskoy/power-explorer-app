import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { BehaviorSubject, NEVER, Subject, of, throwError } from 'rxjs';
import { NotificationService } from 'src/app/services/notification.service';
import { SessionStore } from 'src/app/services/session-store';
import { SignInState } from 'src/app/tabs/sign-in-state';
import { parse } from '../core/parse';
import { indexOf } from '../core/tree-index';
import { NodeTag } from '../models/node-types';
import { BooleanEntityService } from '../services/entity-services/boolean-entity.service';
import { LinkEntityService } from '../services/entity-services/link-entity.service';
import { MetadataDetailsService, toColumnDetails, toTableDetails } from '../services/entity-services/metadata-details.service';
import { PicklistEntityService } from '../services/entity-services/picklist-entity.service';
import { StatusEntityService } from '../services/entity-services/status-entity.service';
import { QueryStore } from '../store/query-store';
import { MetadataPanelComponent } from './metadata-panel.component';

const notFound = () => throwError(() => new HttpErrorResponse({ status: 404 }));
const broken = () => throwError(() => new HttpErrorResponse({ status: 500 }));
const noLinks = { OneToManyRelationships: [], ManyToOneRelationships: [], ManyToManyRelationships: [] };
const account = toTableDetails({ LogicalName: 'account', SchemaName: 'Account' });
const industry = toColumnDetails({ LogicalName: 'industrycode', AttributeType: 'Picklist' });
const options = (count: number) => Array.from({ length: count }, (_, at) => ({ value: at + 1, label: `Option ${at + 1}` }));

describe('MetadataPanelComponent', () => {
  let details: { changes$: Subject<void>; getTable: ReturnType<typeof vi.fn>; getColumn: ReturnType<typeof vi.fn> };
  let links: { getLinkEntities: ReturnType<typeof vi.fn> };
  let picklists: { getOptions: ReturnType<typeof vi.fn> };
  let signIn: { needed$: BehaviorSubject<boolean>; ask: ReturnType<typeof vi.fn> };
  let fixture: ComponentFixture<MetadataPanelComponent>;

  beforeEach(() => {
    details = { changes$: new Subject<void>(), getTable: vi.fn(() => of(account)), getColumn: vi.fn(() => of(industry)) };
    links = { getLinkEntities: vi.fn(() => of(noLinks)) };
    picklists = { getOptions: vi.fn(() => of(options(3))) };
    signIn = { needed$: new BehaviorSubject(false), ask: vi.fn() };
  });

  /** Shows the first node with the tag and gives back a way to select another one. */
  function show(tag: NodeTag, xml = '<fetch><entity name="account"><attribute name="industrycode"/></entity></fetch>') {
    let ids = 0;
    const result = parse(xml, { unknownAttributes: 'warning', newId: () => `n${++ids}` });
    const tree = (result as Extract<typeof result, { tree: unknown }>).tree;
    const nodes = indexOf(tree).nodes.filter(node => node.tag === tag);
    const state$ = new BehaviorSubject({ tree, selectedId: nodes[0].id });

    TestBed.configureTestingModule({
      imports: [MetadataPanelComponent],
      providers: [
        { provide: QueryStore, useValue: { state$ } },
        { provide: SessionStore, useValue: { environment$: of({ url: 'https://environment.example' }) } },
        { provide: SignInState, useValue: signIn },
        { provide: MetadataDetailsService, useValue: details },
        { provide: LinkEntityService, useValue: links },
        { provide: PicklistEntityService, useValue: picklists },
        { provide: StatusEntityService, useValue: {} },
        { provide: BooleanEntityService, useValue: {} },
        { provide: NotificationService, useValue: { showError: vi.fn() } }
      ]
    });
    fixture = TestBed.createComponent(MetadataPanelComponent);
    fixture.detectChanges();

    return (at: number) => {
      state$.next({ tree, selectedId: nodes[at].id });
      fixture.detectChanges();
    };
  }

  const host = () => fixture.nativeElement as HTMLElement;
  const all = (selector: string) => Array.from(host().querySelectorAll<HTMLElement>(selector));
  const message = () => host().querySelector('.metadata-message p')?.textContent!.trim();
  const button = (text: string) => all('button').find(element => element.textContent!.trim() === text)!;
  const tabStops = () => all('[data-cell]').filter(cell => cell.tabIndex === 0);

  function click(element: HTMLElement): void {
    element.click();
    fixture.detectChanges();
  }

  function type(text: string): void {
    const input = host().querySelector('input')!;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  function press(element: Element, key: string): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    element.dispatchEvent(event);
    fixture.detectChanges();
    return event;
  }

  it('asks for a sign-in and sends nothing before it', () => {
    signIn.needed$.next(true);
    show('entity');

    expect(message()).toBe('Sign in to see the metadata.');
    expect(details.getTable).not.toHaveBeenCalled();
    click(button('Sign in'));
    expect(signIn.ask).toHaveBeenCalled();
  });

  it('tells a column that does not exist from one that could not be loaded', () => {
    details.getColumn.mockImplementation(notFound);
    show('attribute');

    expect(message()).toBe('Column industrycode not found in account.');
    expect(button('Try again')).toBeUndefined();
  });

  it('names the new column while it loads, also when only the table is another', fakeAsync(() => {
    details.getColumn.mockReturnValue(NEVER);
    const select = show('attribute', '<fetch><entity name="account"><attribute name="createdon"/>'
      + '<link-entity name="contact" from="contactid" to="primarycontactid"><attribute name="createdon"/></link-entity></entity></fetch>');
    const wait = () => {
      tick(500);
      fixture.detectChanges();
    };
    const kind = () => host().querySelector('.metadata-kind')!.textContent;
    wait();
    expect(kind()).toBe('Column of account');

    select(1);
    wait();

    expect(kind()).toBe('Column of contact');
  }));

  it('loads again with Try again', () => {
    details.getColumn.mockImplementationOnce(broken);
    show('attribute');
    expect(message()).toBe('Could not load the column industrycode.');

    click(button('Try again'));

    expect(all('.metadata-label').map(label => label.textContent)).toContain('Logical name');
  });

  it('keeps the properties when the relationships fail, and asks only for them again', () => {
    links.getLinkEntities.mockImplementationOnce(broken);
    show('entity');
    expect(message()).toBe('Could not load the relationships of account.');
    expect(all('.metadata-label').length).toBeGreaterThan(0);

    click(button('Try again'));

    expect(all('.metadata-section-title').map(title => title.textContent)).toEqual(['One to many', 'Many to one', 'Many to many']);
    expect(details.getTable).toHaveBeenCalledTimes(1);
  });

  it('is one Tab stop that the arrows walk', () => {
    show('attribute');
    const cells = all('[data-cell]');
    expect(tabStops()).toEqual([cells[0]]);

    cells[0].focus();
    press(cells[0], 'ArrowDown');
    expect(document.activeElement).toBe(cells[1]);
    expect(tabStops()).toEqual([cells[1]]);

    // The last row is a choice: a number and a label. End keeps the place in the row
    press(cells[1], 'End');
    expect(document.activeElement).toBe(cells[cells.length - 2]);
    press(document.activeElement!, 'ArrowRight');
    expect(document.activeElement).toBe(cells[cells.length - 1]);
  });

  it('clears the search with the first Escape and leaves the next one to others', () => {
    show('attribute');
    const input = host().querySelector('input')!;
    type('logical');

    expect(press(input, 'Escape').defaultPrevented).toBe(true);
    expect(input.value).toBe('');
    expect(press(input, 'Escape').defaultPrevented).toBe(false);
  });

  it('shows a long list in parts and focuses the first new row', () => {
    picklists.getOptions.mockReturnValue(of(options(260)));
    show('attribute');
    const rows = () => all('.metadata-rows .metadata-row');
    expect(rows()).toHaveLength(50);

    click(button('Show 200 more'));

    expect(rows()).toHaveLength(250);
    expect(rows()[50].contains(document.activeElement)).toBe(true);
    expect(tabStops()).toEqual([document.activeElement]);
    click(button('Show 10 more'));
    expect(rows()).toHaveLength(260);
  });

  it('asks again after Reload metadata', () => {
    show('attribute');

    details.changes$.next();
    fixture.detectChanges();

    expect(details.getColumn).toHaveBeenCalledTimes(2);
  });
});
