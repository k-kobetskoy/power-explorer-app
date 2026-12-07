import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { BehaviorSubject, NEVER, Observable } from 'rxjs';
import { EntityModel } from 'src/app/models/incoming/environment/entity-model';
import { ACTIVE_ACCOUNT_MODEL, ACTIVE_ENVIRONMENT_MODEL } from 'src/app/models/tokens';
import { AttributeData } from '../../models/constants/attribute-data';
import { QueryNode } from '../../models/query-node';
import { EntityEntityService } from '../../services/entity-services/entity-entity.service';
import { NodeTreeService } from '../../services/node-tree.service';
import { provideQueryBuilderTesting } from '../../services/query-builder-test-providers';
import { TreePanelComponent } from '../../tree-panel/tree-panel.component';
import { ControlPanelComponent } from '../control-panel.component';

describe('Query forms: lists of suggestions', () => {
  const entities: EntityModel[] = ['account', 'contact', 'lead']
    .map(logicalName => ({ logicalName, displayName: '', entitySetName: logicalName }));

  let fixture: ComponentFixture<ControlPanelComponent>;
  let nodeTree: NodeTreeService;
  let entityService: EntityEntityService;
  let entity: QueryNode;

  /** The list is read from the cache, as the service does it: the flag is raised by the call and lowered when the list arrives. */
  function fromCache() {
    spyOn(entityService, 'getEntities').and.callFake((isLoading = false) => {
      if (isLoading) {
        entityService.getEntitiesIsLoading$.next(true);
      }
      return new Observable<EntityModel[]>(subscriber => {
        if (isLoading) {
          entityService.getEntitiesIsLoading$.next(false);
        }
        subscriber.next(entities);
      });
    });
  }

  /** A request that has not been answered yet */
  function pending() {
    spyOn(entityService, 'getEntities').and.callFake((isLoading = false) => {
      return new Observable<EntityModel[]>(subscriber => {
        if (isLoading) {
          entityService.getEntitiesIsLoading$.next(true);
        }
        return NEVER.subscribe(subscriber);
      });
    });
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ControlPanelComponent, TreePanelComponent],
      providers: [
        ...provideQueryBuilderTesting(),
        provideNoopAnimations(),
        // Signed in to an environment: only then the entity form follows the loading flag
        { provide: ACTIVE_ENVIRONMENT_MODEL, useValue: new BehaviorSubject({ url: 'https://org.example.com', apiUrl: 'https://org.example.com/api', friendlyName: 'Org', urlName: 'org' }) },
        { provide: ACTIVE_ACCOUNT_MODEL, useValue: new BehaviorSubject({ username: 'user' }) },
      ]
    });
    entityService = TestBed.inject(EntityEntityService);
    nodeTree = TestBed.inject(NodeTreeService);
    entity = nodeTree.getNodeTree().value.root.next;
    fixture = TestBed.createComponent(ControlPanelComponent);
  });

  function settle(): void {
    fixture.detectChanges();
    tick(100);
    fixture.detectChanges();
  }

  function select(node: QueryNode): void {
    nodeTree.selectedNode$ = node;
    settle();
  }

  function finish(): void {
    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }

  const spinner = () => (fixture.nativeElement as HTMLElement).querySelector('app-entity-form hlm-spinner');
  const input = () => (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('app-entity-form input');
  const options = () => document.querySelectorAll('hlm-autocomplete-item');

  describe('the loading spinner', () => {
    it('is not shown when the list comes from the cache, although nobody has opened the list', fakeAsync(() => {
      fromCache();

      select(entity);

      expect(spinner()).toBeNull();
      finish();
    }));

    it('is shown while the list is really requested, also with the list closed', fakeAsync(() => {
      pending();

      select(entity);

      expect(spinner()).not.toBeNull();
      finish();
    }));
  });

  describe('opening the list', () => {
    beforeEach(() => fromCache());

    it('shows the suggestions when the field gets the focus, without typing', fakeAsync(() => {
      select(entity);
      expect(options().length).toBe(0);

      input().dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      settle();

      expect(options().length).toBe(entities.length);
      finish();
    }));

    it('shows the suggestions when the field is clicked', fakeAsync(() => {
      select(entity);

      input().click();
      settle();

      expect(options().length).toBe(entities.length);
      finish();
    }));

    it('closes on a click outside and does not take the focus back', fakeAsync(() => {
      document.body.appendChild(fixture.nativeElement);
      select(entity);
      const field = input();
      field.focus();
      settle();
      expect(options().length).toBe(entities.length);

      // the browser takes the focus on mousedown, a synthetic click does not
      field.blur();
      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      document.body.click();
      settle();
      settle();

      expect(document.activeElement).not.toBe(field);
      expect(options().length).toBe(0);
      fixture.nativeElement.remove();
      finish();
    }));

    it('is not opened by the clear button next to the field', fakeAsync(() => {
      entity.setAttribute(AttributeData.Entity.Name, 'account');
      select(entity);

      (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('app-entity-form [aria-label=Clear]').click();
      settle();

      expect(options().length).toBe(0);
      finish();
    }));

    it('still filters by what is typed', fakeAsync(() => {
      select(entity);
      input().dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      settle();

      input().value = 'con';
      input().dispatchEvent(new Event('input'));
      settle();
      settle();

      expect(Array.from(options()).map(option => option.textContent.trim())).toEqual(['contact']);
      finish();
    }));
  });
});
