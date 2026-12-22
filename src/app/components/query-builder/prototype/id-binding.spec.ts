/// <reference types="node" />
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { userEvent } from 'vitest/browser';
import { FormHostComponent, IdBoundFormComponent } from './id-bound-form.component';
import { setAttribute } from './commands';
import { BuilderStore } from './store';
import { ModelNode } from './tree';
import { entityNameQuery } from './test-queries';

const attribute = (id: string, name: string, alias: string): ModelNode =>
  ({ id, tag: 'attribute', attributes: [{ name: 'name', value: name }, { name: 'alias', value: alias }], children: [] });

/** A query of about 1,000 attribute nodes, so that the form is bound in a big tree. */
function bigTree(prefix: string, alias = 'revenue_sum'): ModelNode {
  const size = entityNameQuery(1000).nodeCount;
  const children = [attribute(`${prefix}-target`, 'revenue', alias)];
  for (let i = 0; i < size; i++) children.push(attribute(`${prefix}-${i}`, `column${i}`, ''));
  return { id: `${prefix}-fetch`, tag: 'fetch', attributes: [], children: [{ id: `${prefix}-entity`, tag: 'entity', attributes: [], children }] };
}

describe('PER-236 prototype: a form bound by node id', () => {
  let fixture: ComponentFixture<FormHostComponent>;
  let store: BuilderStore;

  beforeEach(async () => {
    store = new BuilderStore(bigTree('a'), 'a-target');
    fixture = TestBed.createComponent(FormHostComponent);
    fixture.componentRef.setInput('store', store);
    fixture.autoDetectChanges();
    await fixture.whenStable();
  });

  afterEach(() => fixture.destroy());

  const input = (id: string) => (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(`#${id}`)!;
  const form = (): IdBoundFormComponent => fixture.debugElement.query(By.directive(IdBoundFormComponent)).componentInstance;
  const settle = async () => {
    await new Promise(resolve => setTimeout(resolve, 100));
    await fixture.whenStable();
  };
  const inTree = (id: string, name: string) => {
    let value: string | undefined;
    store.attribute$(id, name).subscribe(current => value = current).unsubscribe();
    return value;
  };

  it('P3 keeps focus, cursor and text while typing in the middle of the value', async () => {
    const field = input('proto-alias');
    const component = form();
    field.focus();
    field.setSelectionRange(7, 7);

    for (const [i, key] of [...' total'].entries()) {
      await userEvent.keyboard(key);
      await settle();
      expect(input('proto-alias')).toBe(field);
      expect(document.activeElement).toBe(field);
      expect(field.selectionStart).toBe(8 + i);
    }
    await userEvent.keyboard('{Backspace}');

    expect(field.value).toBe('revenue tota_sum');
    expect(field.selectionStart).toBe(12);
    expect(inTree('a-target', 'alias')).toBe('revenue tota_sum');
    expect(form()).toBe(component);
    expect(store.dispatched).toBe(7);
  });

  it('P3 keeps the cursor when another command changes another node', async () => {
    const field = input('proto-alias');
    field.focus();
    field.setSelectionRange(3, 3);

    store.dispatch(setAttribute('a-5', 'alias', 'other'));
    await settle();

    expect(document.activeElement).toBe(field);
    expect(field.selectionStart).toBe(3);
  });

  it('P4 shows the value of the tree after Undo, in a new form that writes nothing', async () => {
    const before = form();
    input('proto-alias').focus();
    await userEvent.keyboard('{End}_x');
    await settle();
    store.undo();
    store.undo();
    await settle();
    const dispatched = store.dispatched;

    expect(form()).not.toBe(before);
    expect(input('proto-alias').value).toBe('revenue_sum');
    expect(inTree('a-target', 'alias')).toBe('revenue_sum');
    await settle();
    expect(store.dispatched).toBe(dispatched);
  });

  it('P4 shows the parsed value after Parse, in a new form that writes nothing', async () => {
    const before = form();
    input('proto-alias').focus();

    store.replaceTree(bigTree('b', 'parsed'), 'b-target');
    await settle();

    expect(form()).not.toBe(before);
    expect(input('proto-alias').value).toBe('parsed');
    expect(store.dispatched).toBe(0);
  });

  async function undoWithTextInTheNameField(): Promise<void> {
    store.dispatch(setAttribute('a-target', 'alias', 'first'));
    input('proto-name').focus();
    await userEvent.keyboard('{End}typed');
    store.undo();
    await settle();
  }

  it('P4 Undo with the focus still in a commit-on-blur field: removing the form fires blur, which writes the typed text into the restored tree', async () => {
    await undoWithTextInTheNameField();

    expect(store.dispatched).toBe(2);
    expect(inTree('a-target', 'name')).toBe('revenuetyped');
    expect(inTree('a-target', 'alias')).toBe('revenue_sum');
    expect(input('proto-name').value).toBe('revenuetyped');
  });

  it('P4 the same Undo writes nothing when the commit checks the epoch of its form', async () => {
    fixture.destroy();
    fixture = TestBed.createComponent(FormHostComponent);
    fixture.componentRef.setInput('store', store);
    fixture.componentRef.setInput('guardEpoch', true);
    fixture.autoDetectChanges();
    await fixture.whenStable();

    await undoWithTextInTheNameField();

    expect(store.dispatched).toBe(1);
    expect(inTree('a-target', 'name')).toBe('revenue');
    expect(input('proto-name').value).toBe('revenue');
  });

  it('P4 keeps a typed name when the field is left before Undo', async () => {
    store.dispatch(setAttribute('a-target', 'alias', 'first'));
    input('proto-name').focus();
    await userEvent.keyboard('{End}typed');

    (document.activeElement as HTMLElement).blur();
    expect(inTree('a-target', 'name')).toBe('revenuetyped');
    store.undo();
    await settle();

    expect(input('proto-name').value).toBe('revenue');
    expect(inTree('a-target', 'name')).toBe('revenue');
    expect(inTree('a-target', 'alias')).toBe('first');
  });
});
