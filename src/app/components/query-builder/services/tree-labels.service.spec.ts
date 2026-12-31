import { TestBed, fakeAsync, flushMicrotasks } from '@angular/core/testing';
import { TreeNameModeService } from 'src/app/services/tree-name-mode.service';
import { AttributeData } from '../models/constants/attribute-data';
import { MetadataSnapshotService } from './metadata-snapshot.service';
import { provideQueryBuilderTesting } from './query-builder-test-providers';
import { testQuery } from './query-testing';
import { TreeLabelsService } from './tree-labels.service';

describe('TreeLabelsService (PER-355)', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [...provideQueryBuilderTesting()] }));
  afterEach(() => TestBed.inject(TreeNameModeService).setMode('logical'));

  function start() {
    const load = vi.spyOn(TestBed.inject(MetadataSnapshotService), 'load').mockImplementation(() => undefined);
    TestBed.inject(TreeLabelsService);
    testQuery().root.next!.setAttribute(AttributeData.Entity.Name, 'account');
    flushMicrotasks();
    return load;
  }

  it('asks for no list while the tree has logical names', fakeAsync(() => {
    expect(start()).not.toHaveBeenCalled();
  }));

  it('asks for the lists of the names, also after the setting is changed', fakeAsync(() => {
    const load = start();

    TestBed.inject(TreeNameModeService).setMode('both');
    flushMicrotasks();

    expect(load).toHaveBeenLastCalledWith([{ kind: 'entities' }]);
  }));
});
