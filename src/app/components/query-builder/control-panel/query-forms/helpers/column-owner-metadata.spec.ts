import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { of } from 'rxjs';
import { AttributeData } from '../../../models/constants/attribute-data';
import { QueryNodeData } from '../../../models/constants/query-node-data';
import { SessionStore } from 'src/app/services/session-store';
import { EntityEntityService } from '../../../services/entity-services/entity-entity.service';
import { NodeTreeService } from '../../../services/node-tree.service';
import { provideQueryBuilderTesting } from '../../../services/query-builder-test-providers';
import { QueryChecksService } from '../../../services/query-checks.service';
import { QueryStore } from '../../../store/query-store';
import { columnOwnerIsValid$, columnOwnerMetadata$ } from './entity-metadata';

describe('columnOwnerMetadata$', () => {
  function setUp() {
    TestBed.configureTestingModule({ providers: [...provideQueryBuilderTesting()] });
    vi.spyOn(TestBed.inject(EntityEntityService), 'getEntities').mockReturnValue(of([
      { logicalName: 'account', displayName: 'Account', entitySetName: 'accounts' },
      { logicalName: 'contact', displayName: 'Contact', entitySetName: 'contacts' }
    ]));
    const nodeTree = TestBed.inject(NodeTreeService);
    const entity = nodeTree.getNodeTree().value.root.next;
    entity!.setAttribute(AttributeData.Entity.Name, 'account');
    const link = nodeTree.addNode(QueryNodeData.Link.NodeName, entity);
    link.setAttribute(AttributeData.Link.Entity, 'contact');
    link.setAttribute(AttributeData.Link.Alias, 'c');
    const filter = nodeTree.addNode(QueryNodeData.Filter.NodeName, entity);
    const condition = nodeTree.addNode(QueryNodeData.Condition.NodeName, filter);
    tick(100);
    return condition;
  }

  function loadedFor(condition: ReturnType<typeof setUp>): string[] {
    const loaded: string[] = [];
    const shown: string[] = [];
    columnOwnerMetadata$(TestBed.inject(QueryChecksService), TestBed.inject(QueryStore).tree$, condition.id, {
      load: (name: string) => { loaded.push(name); return of(name); },
      empty: '',
      retryOn$: of()
    }).subscribe(value => shown.push(value));
    tick(100);
    return shown;
  }

  it('loads the parent entity for a condition without entityname', fakeAsync(() => {
    expect(loadedFor(setUp())).toEqual(['account']);
  }));

  it('loads the link-entity found by alias', fakeAsync(() => {
    const condition = setUp();
    condition.setAttribute(AttributeData.Condition.Entity, 'c');
    expect(loadedFor(condition)).toEqual(['contact']);
  }));

  it('loads the link-entity found by name when it has no alias', fakeAsync(() => {
    const condition = setUp();
    condition.getRootNode().next!.next!.setAttribute(AttributeData.Link.Alias, '');
    condition.setAttribute(AttributeData.Condition.Entity, 'contact');
    expect(loadedFor(condition)).toEqual(['contact']);
  }));

  it('is empty when no link-entity matches', fakeAsync(() => {
    const condition = setUp();
    condition.setAttribute(AttributeData.Condition.Entity, 'missing');
    expect(loadedFor(condition)).toEqual(['']);
  }));
});

describe('columnOwnerIsValid$ (PER-208, PER-161)', () => {
  // The parent entity is valid; the link-entity `contact` (alias `c`) is valid unless its name is changed
  function setUp() {
    TestBed.configureTestingModule({ providers: [...provideQueryBuilderTesting()] });
    // Without an environment every name counts as valid
    TestBed.inject(SessionStore).setEnvironment({ url: 'https://org.crm.dynamics.com', apiUrl: 'https://org.crm.dynamics.com', friendlyName: 'Test', urlName: 'org' });
    vi.spyOn(TestBed.inject(EntityEntityService), 'getEntities').mockReturnValue(of([
      { logicalName: 'account', displayName: 'Account', entitySetName: 'accounts' },
      { logicalName: 'contact', displayName: 'Contact', entitySetName: 'contacts' }
    ]));
    const nodeTree = TestBed.inject(NodeTreeService);
    const entity = nodeTree.getNodeTree().value.root.next;
    entity!.setAttribute(AttributeData.Entity.Name, 'account');
    const link = nodeTree.addNode(QueryNodeData.Link.NodeName, entity);
    link.setAttribute(AttributeData.Link.Entity, 'contact');
    link.setAttribute(AttributeData.Link.Alias, 'c');
    const filter = nodeTree.addNode(QueryNodeData.Filter.NodeName, entity);
    const condition = nodeTree.addNode(QueryNodeData.Condition.NodeName, filter);
    tick(100);
    return { entity, link, condition };
  }

  function validity(condition: ReturnType<typeof setUp>['condition']): () => boolean {
    let last: boolean;
    columnOwnerIsValid$(TestBed.inject(QueryChecksService), TestBed.inject(QueryStore).tree$, condition.id).subscribe(value => last = value);
    tick(100);
    return () => last;
  }

  it('follows the parent entity when the condition has no entityname', fakeAsync(() => {
    const { entity, condition } = setUp();
    const isValid = validity(condition);
    expect(isValid()).toBe(true);

    entity!.setAttribute(AttributeData.Entity.Name, 'no_such_entity');
    tick(100);
    expect(isValid()).toBe(false);
  }));

  it('follows the link-entity that entityname names, not the parent entity', fakeAsync(() => {
    const { entity, link, condition } = setUp();
    condition.setAttribute(AttributeData.Condition.Entity, 'c');
    const isValid = validity(condition);
    expect(isValid()).toBe(true);

    link.setAttribute(AttributeData.Link.Entity, 'no_such_entity');
    tick(100);
    expect(isValid()).toBe(false);

    link.setAttribute(AttributeData.Link.Entity, 'contact');
    entity!.setAttribute(AttributeData.Entity.Name, 'no_such_entity');
    tick(100);
    expect(isValid()).toBe(true);
  }));

  it('is false when entityname names no entity', fakeAsync(() => {
    const { condition } = setUp();
    condition.setAttribute(AttributeData.Condition.Entity, 'missing');
    expect(validity(condition)()).toBe(false);
  }));
});
