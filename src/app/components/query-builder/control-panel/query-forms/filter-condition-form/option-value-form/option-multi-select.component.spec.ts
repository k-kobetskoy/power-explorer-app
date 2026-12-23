import { DestroyRef } from '@angular/core';
import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, flushMicrotasks, tick } from '@angular/core/testing';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { AttributeData } from '../../../../models/constants/attribute-data';
import { QueryNodeData } from '../../../../models/constants/query-node-data';
import { VALUES_FIELD } from '../../../../models/node-errors';
import { QueryNode } from '../../../../models/query-node';
import { EditorTextService } from '../../../../services/editor-text.service';
import { MultiValueNodesService } from '../../../../services/multi-value-nodes.service';
import { NodeTreeService } from '../../../../services/node-tree.service';
import { provideQueryBuilderTesting } from '../../../../services/query-builder-test-providers';
import { UnparsedEditsService } from '../../../../services/unparsed-edits.service';
import { FakeDialogService, registerFakeEditor } from '../../../../services/unparsed-edits-testing';
import { SelectOption } from '../../helpers/option-label.pipe';
import { FormErrors, FormErrorsFactory } from '../../shared/form-errors';
import { OptionMultiSelectComponent } from './option-multi-select.component';
import { OptionSource } from './option-value-form.component';
import { queryText } from '../../../../services/query-model-testing';

describe('OptionMultiSelectComponent', () => {
  const industries: SelectOption[] = [
    { value: '1', label: 'Accounting' },
    { value: '2', label: 'Agriculture' },
    { value: '7', label: 'Consulting' }
  ];
  const booleans: SelectOption[] = [{ value: '1', label: 'Do Not Allow' }, { value: '0', label: 'Allow' }];

  let dialog: FakeDialogService;
  let fixture: ComponentFixture<OptionMultiSelectComponent>;
  let el: HTMLElement;
  let condition: QueryNode;
  let service: MultiValueNodesService;
  let tree: NodeTreeService;
  let errors: FormErrors;

  function setup(initial: string[], options: SelectOption[] = industries, source: OptionSource = 'picklist', loading = false) {
    dialog = new FakeDialogService();
    TestBed.configureTestingModule({
      imports: [OptionMultiSelectComponent],
      providers: [...provideQueryBuilderTesting(), { provide: HlmDialogService, useValue: dialog }]
    });
    tree = TestBed.inject(NodeTreeService);
    service = TestBed.inject(MultiValueNodesService);
    const entity = tree.getNodeTree().value.root.next;
    condition = tree.addNode(QueryNodeData.Filter.NodeName, entity).next!;
    condition.setAttribute(AttributeData.Condition.Attribute, 'pet_priority');
    condition.setAttribute(AttributeData.Condition.Operator, 'in');
    tree.addValueNodes(condition, initial);
    fixture = TestBed.createComponent(OptionMultiSelectComponent);
    errors = TestBed.inject(FormErrorsFactory).create(
      condition.id, { [VALUES_FIELD]: { timing: 'afterLeave', enter: false, hideWhileTyping: false } }, TestBed.inject(DestroyRef));
    fixture.componentRef.setInput('selectedNode', condition);
    fixture.componentRef.setInput('errors', errors);
    fixture.componentRef.setInput('source', source);
    fixture.componentRef.setInput('options', options);
    fixture.componentRef.setInput('loading', loading);
    el = fixture.nativeElement;
    settle();
  }

  function settle(): void {
    fixture.detectChanges();
    tick(100);
    fixture.detectChanges();
  }

  function finish(): void {
    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }

  function editInEditor(): void {
    const editorText = TestBed.inject(EditorTextService);
    editorText.giveTreeText(queryText());
    registerFakeEditor(TestBed.inject(UnparsedEditsService), editorText);
    editorText.publish(queryText());
    editorText.publish('<fetch top="99" />');
  }

  function answer(choice: 'cancel' | 'discard'): void {
    dialog.answer(choice);
    flushMicrotasks();
    settle();
    tick(1);
    settle();
  }

  const values = () => service.getValueNodes(condition).map(node => service.valueOf(node));
  const component = () => fixture.componentInstance;
  const shown = () => component().selection.value;
  const chips = () => Array.from(el.querySelectorAll('li')).map(chip =>
    Array.from(chip.querySelectorAll('.chip-text, .chip-code')).map(part => part.textContent.trim()).join(' '));
  const countText = () => el.querySelector('.fl-select-count')!.textContent.trim();
  const link = () => Array.from(el.querySelectorAll('button')).find(candidate => candidate.textContent.trim() === 'Enter codes instead');
  const trigger = () => el.querySelector<HTMLButtonElement>('[data-slot=select-trigger]');

  function choose(...next: string[]): void {
    component().selection.setValue(next);
    settle();
  }

  describe('what it shows', () => {
    it('checks the options that the condition has and shows a chip with the name and the code for each value', fakeAsync(() => {
      setup(['7', '1']);

      expect(shown()).toEqual(['1', '7']);
      expect(chips()).toEqual(['Consulting 7', 'Accounting 1']);
      expect(countText()).toBe('2 selected');
      finish();
    }));

    it('marks a value that is not in the list, and counts it', fakeAsync(() => {
      setup(['1', '999']);

      expect(chips()).toEqual(['Accounting 1', '999 not in the list']);
      expect(el.querySelectorAll('.chip-missing').length).toBe(1);
      expect(countText()).toBe('2 selected');
      finish();
    }));

    it('does not count an empty value, but shows it', fakeAsync(() => {
      setup(['1', '']);

      expect(chips()).toEqual(['Accounting 1', 'empty']);
      expect(countText()).toBe('1 selected');
      expect(el.querySelectorAll('.chip-missing').length).toBe(0);
      finish();
    }));

    it('shows only the codes, none of them marked, while the options load', fakeAsync(() => {
      setup(['1', '999'], [], 'picklist', true);

      expect(chips()).toEqual(['1', '999']);
      expect(el.querySelectorAll('.chip-missing').length).toBe(0);
      expect(el.querySelector('hlm-spinner')).toBeTruthy();
      finish();
    }));

    it('checks the option 1 for a Boolean that holds true in the XML, and the option 0 for false', fakeAsync(() => {
      setup(['true', 'false'], booleans, 'boolean');

      expect(shown()).toEqual(['1', '0']);
      expect(chips()).toEqual(['Do Not Allow 1', 'Allow 0']);
      expect(el.querySelectorAll('.chip-missing').length).toBe(0);
      finish();
    }));

    it('offers the codes only when there are options', fakeAsync(() => {
      setup([]);
      expect(link()).toBeTruthy();
      finish();
    }));

    it('asks for the codes with the link', fakeAsync(() => {
      setup([]);
      const asked = vi.fn().mockName('enterCodes');
      component().enterCodes.subscribe(asked);

      link()!.click();

      expect(asked).toHaveBeenCalled();
      finish();
    }));

    it('follows the tree: a value removed or changed elsewhere changes the checks and the chips', fakeAsync(() => {
      setup(['1', '7']);

      tree.removeNodes([service.getValueNodes(condition)[0]]);
      settle();
      expect(shown()).toEqual(['7']);
      expect(chips()).toEqual(['Consulting 7']);

      service.getValueNodes(condition)[0].attributes$.value[0].value$.next('2');
      tree.addValueNodes(condition, ['1']);
      settle();
      expect(shown()).toEqual(['1', '2']);
      finish();
    }));
  });

  describe('writing the difference', () => {
    it('a check adds one value with the code at the end and leaves the others as they are', fakeAsync(() => {
      setup(['7', '999']);
      const nodes = service.getValueNodes(condition);

      choose('7', '2');

      expect(values()).toEqual(['7', '999', '2']);
      expect(service.getValueNodes(condition).slice(0, 2)).toEqual(nodes);
      finish();
    }));

    it('an uncheck removes the nodes of the option, repeats included, and nothing else', fakeAsync(() => {
      setup(['7', '999', '1', '7', '']);

      choose('1');

      expect(values()).toEqual(['999', '1', '']);
      expect(shown()).toEqual(['1']);
      finish();
    }));

    it('writes 1 or 0 for a Boolean, never true or false', fakeAsync(() => {
      setup(['true'], booleans, 'boolean');

      choose('1', '0');

      expect(values()).toEqual(['true', '0']);
      finish();
    }));

    it('unchecks a Boolean option that the XML holds as true', fakeAsync(() => {
      setup(['true', 'false', '1'], booleans, 'boolean');

      choose('0');

      expect(values()).toEqual(['false']);
      finish();
    }));

    it('a pick in the list is written in the same way', fakeAsync(() => {
      setup(['1']);

      trigger()!.click();
      settle();
      const items = Array.from(document.querySelectorAll<HTMLElement>('hlm-select-item'));
      items.find(item => item.textContent.includes('Consulting'))!.click();
      settle();
      items.find(item => item.textContent.includes('Accounting'))!.click();
      settle();

      expect(values()).toEqual(['7']);
      finish();
    }));

    it('puts aria-multiselectable on the open list', fakeAsync(() => {
      setup([]);

      trigger()!.click();
      settle();
      tick(100);
      settle();

      expect(document.querySelector('[role=listbox]')?.getAttribute('aria-multiselectable')).toBe('true');
      finish();
    }));
  });

  describe('searching the list by typing', () => {
    function typeInList(letter: string): string {
      trigger()!.click();
      settle();
      trigger()!.dispatchEvent(new KeyboardEvent('keydown', { key: letter, bubbles: true, cancelable: true }));
      tick(500);
      settle();
      return document.querySelector('hlm-select-item[data-highlighted]')?.textContent.replace(/\s+/g, ' ').trim() ?? '';
    }

    it('a letter moves the highlight to the option whose name starts with it, not to a code', fakeAsync(() => {
      setup([]);

      expect(typeInList('c')).toContain('Consulting');
      finish();
    }));

    it('does the same for a Boolean, by the name of the option', fakeAsync(() => {
      setup([], booleans, 'boolean');

      expect(typeInList('a')).toContain('Allow (0)');
      finish();
    }));
  });

  describe('removing', () => {
    it('the x of a chip removes only its own node', fakeAsync(() => {
      setup(['7', '1', '7']);

      el.querySelectorAll<HTMLButtonElement>('.chip-remove')[0].click();
      settle();

      expect(values()).toEqual(['1', '7']);
      finish();
    }));

    it('Remove all values removes every node, the empty one and the one not in the list too', fakeAsync(() => {
      setup(['7', '999', '']);

      el.querySelector<HTMLButtonElement>('button[aria-label="Remove all values"]')!.click();
      settle();

      expect(values()).toEqual([]);
      expect(countText()).toBe('');
      finish();
    }));

    it('has no Remove all values without a value', fakeAsync(() => {
      setup([]);

      expect(el.querySelector('button[aria-label="Remove all values"]')).toBeNull();
      finish();
    }));
  });

  describe('with unparsed edits in the editor', () => {
    it('asks before a check, and Cancel leaves the tree and shows the checks of the tree again', fakeAsync(() => {
      setup(['1']);
      editInEditor();

      choose('1', '7');

      expect(dialog.questions.length).toBe(1);
      expect(values()).toEqual(['1']);

      answer('cancel');

      expect(values()).toEqual(['1']);
      expect(shown()).toEqual(['1']);
      finish();
    }));

    it('Discard writes the check once', fakeAsync(() => {
      setup(['1']);
      editInEditor();

      choose('1', '7');
      answer('discard');

      expect(dialog.questions.length).toBe(1);
      expect(values()).toEqual(['1', '7']);
      expect(shown()).toEqual(['1', '7']);
      finish();
    }));

    it('asks before an uncheck, and Cancel keeps the check', fakeAsync(() => {
      setup(['1', '7']);
      editInEditor();

      choose('7');
      answer('cancel');

      expect(values()).toEqual(['1', '7']);
      expect(shown()).toEqual(['1', '7']);
      finish();
    }));

    it('asks before the x of a chip, and Cancel keeps the value', fakeAsync(() => {
      setup(['1', '7']);
      editInEditor();

      el.querySelectorAll<HTMLButtonElement>('.chip-remove')[0].click();
      settle();
      expect(dialog.questions.length).toBe(1);
      answer('cancel');

      expect(values()).toEqual(['1', '7']);
      finish();
    }));

    it('asks before Remove all values, and Discard removes them', fakeAsync(() => {
      setup(['1', '7']);
      editInEditor();

      el.querySelector<HTMLButtonElement>('button[aria-label="Remove all values"]')!.click();
      settle();
      expect(dialog.questions.length).toBe(1);
      answer('discard');

      expect(values()).toEqual([]);
      finish();
    }));
  });
});
