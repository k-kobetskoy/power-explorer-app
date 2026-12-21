import { TestBed, fakeAsync, flush } from '@angular/core/testing';
import { AttributeData } from 'src/app/components/query-builder/models/constants/attribute-data';
import { QueryNode } from 'src/app/components/query-builder/models/query-node';
import { NodeTreeService } from '../../../node-tree.service';
import { provideQueryBuilderTesting } from '../../../query-builder-test-providers';
import { ValidationResult } from '../../../validation.service';

describe('FetchNodeTopPagingValidatorService', () => {
  const MESSAGE = "Top can't be used together with Page size, Page or Total record count. Clear Top or those fields.";

  let fetch: QueryNode;
  let result: ValidationResult;
  let treeResult: ValidationResult;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideQueryBuilderTesting() });
    const nodeTree = TestBed.inject(NodeTreeService);
    nodeTree.validationResult$.subscribe(value => treeResult = value);
    fetch = nodeTree.getNodeTree().value.root;
    fetch.validationResult$.subscribe(value => result = value);
    fetch.next!.setAttribute(AttributeData.Entity.Name, 'account');
    fetch.setAttribute(AttributeData.Root.Top, '');
  });

  const set = (attribute: typeof AttributeData.Root.Top, value: string) => fetch.setAttribute(attribute, value);

  function expectErrorOnTop(): void {
    expect(result.isValid).toBe(false);
    expect(result.errors).toEqual([MESSAGE]);
    expect(result.targets).toEqual([{ field: 'top' }]);
    expect(treeResult.isValid).toBe(false);
  }

  it('marks top together with a page size', fakeAsync(() => {
    set(AttributeData.Root.Top, '10');
    set(AttributeData.Root.RecordsPerPage, '50');

    expectErrorOnTop();
    flush();
  }));

  it('marks top together with a page', fakeAsync(() => {
    set(AttributeData.Root.Top, '10');
    set(AttributeData.Root.Page, '2');

    expectErrorOnTop();
    flush();
  }));

  it('marks top together with returntotalrecordcount set to true or 1', fakeAsync(() => {
    set(AttributeData.Root.Top, '10');
    set(AttributeData.Root.TotalRecordsCount, 'true');
    expectErrorOnTop();

    set(AttributeData.Root.TotalRecordsCount, '1');
    expectErrorOnTop();
    flush();
  }));

  it('accepts top alone', fakeAsync(() => {
    set(AttributeData.Root.Top, '10');

    expect(result.isValid).toBe(true);
    expect(treeResult.isValid).toBe(true);
    flush();
  }));

  it('accepts page size, page and total record count without top', fakeAsync(() => {
    set(AttributeData.Root.RecordsPerPage, '50');
    set(AttributeData.Root.Page, '2');
    set(AttributeData.Root.TotalRecordsCount, 'true');

    expect(result.isValid).toBe(true);
    expect(treeResult.isValid).toBe(true);
    flush();
  }));

  it('accepts top together with returntotalrecordcount set to false or 0', fakeAsync(() => {
    set(AttributeData.Root.Top, '10');
    set(AttributeData.Root.TotalRecordsCount, 'false');
    expect(result.isValid).toBe(true);

    set(AttributeData.Root.TotalRecordsCount, '0');
    expect(result.isValid).toBe(true);
    flush();
  }));

  it('takes empty and blank values for not set', fakeAsync(() => {
    set(AttributeData.Root.Top, '10');
    set(AttributeData.Root.RecordsPerPage, '');
    set(AttributeData.Root.Page, '   ');
    set(AttributeData.Root.TotalRecordsCount, '');
    expect(result.isValid).toBe(true);

    set(AttributeData.Root.Top, '   ');
    set(AttributeData.Root.RecordsPerPage, '50');
    expect(result.isValid).toBe(true);
    flush();
  }));

  it('drops the error when Top is cleared', fakeAsync(() => {
    set(AttributeData.Root.Top, '10');
    set(AttributeData.Root.RecordsPerPage, '50');
    expectErrorOnTop();

    set(AttributeData.Root.Top, '');

    expect(result.isValid).toBe(true);
    expect(treeResult.isValid).toBe(true);
    flush();
  }));

  it('drops the error when the page size, the page or the total record count is cleared', fakeAsync(() => {
    set(AttributeData.Root.Top, '10');
    set(AttributeData.Root.RecordsPerPage, '50');
    set(AttributeData.Root.Page, '2');
    set(AttributeData.Root.TotalRecordsCount, 'true');

    set(AttributeData.Root.RecordsPerPage, '');
    expectErrorOnTop();
    set(AttributeData.Root.Page, '');
    expectErrorOnTop();
    set(AttributeData.Root.TotalRecordsCount, 'false');

    expect(result.isValid).toBe(true);
    flush();
  }));

  it('reads the numbers that the number inputs of the form write', fakeAsync(() => {
    set(AttributeData.Root.Top, 10 as unknown as string);
    set(AttributeData.Root.RecordsPerPage, 50 as unknown as string);

    expectErrorOnTop();

    set(AttributeData.Root.Top, null!);
    expect(result.isValid).toBe(true);
    flush();
  }));

  it('keeps the values the user typed', fakeAsync(() => {
    set(AttributeData.Root.Top, '10');
    set(AttributeData.Root.RecordsPerPage, '50');

    expect(fetch.findAttribute('top')!.value$.value).toBe('10');
    expect(fetch.findAttribute('count')!.value$.value).toBe('50');
    flush();
  }));
});
