import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, flushMicrotasks, tick } from '@angular/core/testing';
import { DestroyRef } from '@angular/core';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { MultiValueFormComponent } from './multi-value-form.component';
import { MultiValueNodesService } from '../../../../services/multi-value-nodes.service';
import { NodeTreeService } from '../../../../services/node-tree.service';
import { EditorTextService } from '../../../../services/editor-text.service';
import { UnparsedEditsService } from '../../../../services/unparsed-edits.service';
import { FakeDialogService, registerFakeEditor } from '../../../../services/unparsed-edits-testing';
import { QueryNodeData } from '../../../../models/constants/query-node-data';
import { AttributeData } from '../../../../models/constants/attribute-data';
import { QueryNode } from '../../../../models/query-node';
import { provideQueryBuilderTesting } from '../../../../services/query-builder-test-providers';
import { FormErrors, FormErrorsFactory } from '../../shared/form-errors';
import { VALUES_FIELD } from '../../../../models/node-errors';

describe('MultiValueFormComponent', () => {
  let dialog: FakeDialogService;
  let fixture: ComponentFixture<MultiValueFormComponent>;
  let el: HTMLElement;
  let condition: QueryNode;
  let service: MultiValueNodesService;
  let tree: NodeTreeService;
  let errors: FormErrors;

  function setup(operator = 'in', initial: string[] = []) {
    dialog = new FakeDialogService();
    TestBed.configureTestingModule({
      imports: [MultiValueFormComponent],
      providers: [...provideQueryBuilderTesting(), { provide: HlmDialogService, useValue: dialog }]
    });
    tree = TestBed.inject(NodeTreeService);
    service = TestBed.inject(MultiValueNodesService);
    const entity = tree.getNodeTree().value.root.next;
    condition = tree.addNode(QueryNodeData.Filter.NodeName, entity).next;
    condition.setAttribute(AttributeData.Condition.Attribute, 'name');
    condition.setAttribute(AttributeData.Condition.Operator, operator);
    tree.addValueNodes(condition, initial);
    fixture = TestBed.createComponent(MultiValueFormComponent);
    errors = TestBed.inject(FormErrorsFactory).create(
      condition, { [VALUES_FIELD]: { timing: 'afterLeave', enter: false, hideWhileTyping: false } }, TestBed.inject(DestroyRef));
    fixture.componentRef.setInput('selectedNode', condition);
    fixture.componentRef.setInput('errors', errors);
    fixture.componentRef.setInput('operator', operator);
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

  const field = () => el.querySelector('#multi-values') as HTMLInputElement;
  const values = () => service.getValueNodes(condition).map(node => service.valueOf(node));
  const chipTexts = () => Array.from(el.querySelectorAll('li:not([hidden]) .chip-text')).map(chip => chip.textContent.trim());
  const removeButtons = () => Array.from(el.querySelectorAll<HTMLButtonElement>('li:not([hidden]) .chip-remove'));
  const counter = () => el.querySelector('.h-6')?.textContent.replace(/\s+/g, ' ').trim();
  const button = (name: string) => Array.from(el.querySelectorAll('button')).find(candidate => candidate.textContent.trim() === name);
  const live = () => el.querySelector('.sr-only').textContent.trim();

  function type(text: string): void {
    field().focus();
    field().value = text;
    field().dispatchEvent(new Event('input'));
    settle();
  }

  function paste(text: string): ClipboardEvent {
    const data = new DataTransfer();
    data.setData('text', text);
    const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
    field().dispatchEvent(event);
    settle();
    return event;
  }

  function press(target: HTMLElement, key: string): void {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    settle();
  }

  function editInEditor(): void {
    const editorText = TestBed.inject(EditorTextService);
    registerFakeEditor(TestBed.inject(UnparsedEditsService), editorText, tree);
    editorText.publish(tree.xmlRequest$.value);
    editorText.publish('<fetch top="99" />');
  }

  function answer(choice: 'cancel' | 'discard'): void {
    dialog.answer(choice);
    flushMicrotasks();
    settle();
    tick(1);
    settle();
  }

  describe('chips', () => {
    it('shows the values of the condition, counted', fakeAsync(() => {
      setup('in', ['Contoso', 'Fabrikam', 'Northwind']);

      expect(chipTexts()).toEqual(['Contoso', 'Fabrikam', 'Northwind']);
      expect(counter()).toContain('3 values');
      expect(button('Remove all')).toBeTruthy();
      finish();
    }));

    it('says "1 value" and offers Remove all from two values only', fakeAsync(() => {
      setup('in', ['a']);

      expect(counter()).toContain('1 value');
      expect(counter()).not.toContain('1 values');
      expect(button('Remove all')).toBeUndefined();
      finish();
    }));

    it('shows nothing under the field when there are no values', fakeAsync(() => {
      setup('in');

      expect(el.querySelector('app-value-chips')).toBeNull();
      expect(counter()).toBeUndefined();
      finish();
    }));

    it('shows an empty value node as "empty" and counts it', fakeAsync(() => {
      setup('in', ['a', '']);

      expect(chipTexts()).toEqual(['a', 'empty']);
      expect(counter()).toContain('2 values');
      expect(removeButtons()[1].getAttribute('aria-label')).toBe('Remove empty value');
      finish();
    }));

    it('follows a value that is removed or changed in the tree while the form is open', fakeAsync(() => {
      setup('in', ['a', 'b', 'c']);

      tree.removeNodes([service.getValueNodes(condition)[1]]);
      settle();
      expect(chipTexts()).toEqual(['a', 'c']);
      expect(counter()).toContain('2 values');

      service.getValueNodes(condition)[0].setAttribute(AttributeData.Value.InnerText, 'z');
      settle();
      expect(chipTexts()).toEqual(['z', 'c']);
      finish();
    }));

    it('removes only the chip that was clicked when values repeat', fakeAsync(() => {
      setup('in', ['a', 'a', 'b']);
      const [first, second] = service.getValueNodes(condition);

      removeButtons()[1].click();
      settle();

      expect(service.getValueNodes(condition)).toEqual([first, jasmine.anything()]);
      expect(service.getValueNodes(condition)).not.toContain(second);
      expect(values()).toEqual(['a', 'b']);
      finish();
    }));

    it('keeps the mouse where it was: the button does not take the focus', fakeAsync(() => {
      setup('in', ['a', 'b']);
      const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });

      removeButtons()[0].dispatchEvent(down);

      expect(down.defaultPrevented).toBeTrue();
      finish();
    }));

    it('is one stop of Tab: only one remove button has tabindex 0, and the arrow keys move along', fakeAsync(() => {
      setup('in', ['a', 'b', 'c']);

      expect(removeButtons().map(b => b.tabIndex)).toEqual([0, -1, -1]);

      removeButtons()[0].focus();
      press(removeButtons()[0], 'ArrowRight');
      expect(document.activeElement).toBe(removeButtons()[1]);
      press(removeButtons()[1], 'End');
      expect(document.activeElement).toBe(removeButtons()[2]);
      press(removeButtons()[2], 'Home');
      expect(document.activeElement).toBe(removeButtons()[0]);
      press(removeButtons()[0], 'ArrowLeft');
      expect(document.activeElement).toBe(removeButtons()[0]);
      finish();
    }));

    for (const key of ['Delete', 'Backspace']) {
      it(`${key} on a remove button removes the value`, fakeAsync(() => {
        setup('in', ['a', 'b']);
        removeButtons()[0].focus();

        press(removeButtons()[0], key);

        expect(values()).toEqual(['b']);
        finish();
      }));
    }

    describe('the focus after a removal from the keyboard', () => {
      it('goes to the next chip', fakeAsync(() => {
        setup('in', ['a', 'b', 'c']);
        removeButtons()[0].focus();

        press(removeButtons()[0], 'Delete');

        expect(values()).toEqual(['b', 'c']);
        expect(document.activeElement).toBe(removeButtons()[0]);
        expect(el.querySelector('.chip-text').textContent).toBe('b');
        finish();
      }));

      it('goes to the previous chip after the last one', fakeAsync(() => {
        setup('in', ['a', 'b', 'c']);
        removeButtons()[2].focus();

        press(removeButtons()[2], 'Delete');

        expect(values()).toEqual(['a', 'b']);
        expect(document.activeElement).toBe(removeButtons()[1]);
        finish();
      }));

      it('goes to the field after the only chip', fakeAsync(() => {
        setup('in', ['a']);
        removeButtons()[0].focus();

        press(removeButtons()[0], 'Delete');

        expect(values()).toEqual([]);
        expect(document.activeElement).toBe(field());
        finish();
      }));

      it('Enter and Space on the button remove it the same way (a click without a position)', fakeAsync(() => {
        setup('in', ['a', 'b']);
        removeButtons()[0].focus();

        removeButtons()[0].click();
        settle();

        expect(values()).toEqual(['b']);
        expect(document.activeElement).toBe(removeButtons()[0]);
        finish();
      }));
    });

    it('Remove all removes every value in one change and puts the focus in the field', fakeAsync(() => {
      setup('in', ['a', 'b', 'c']);
      let changes = 0;
      tree.getNodeTree().subscribe(() => changes++);
      changes = 0;

      button('Remove all').click();
      settle();

      expect(values()).toEqual([]);
      expect(changes).toBe(1);
      expect(document.activeElement).toBe(field());
      expect(live()).toBe('All values removed.');
      finish();
    }));

    it('says what was removed for a screen reader', fakeAsync(() => {
      setup('in', ['Contoso', 'b', 'c']);

      removeButtons()[0].click();
      settle();

      expect(live()).toBe('Removed Contoso. 2 values left.');
      finish();
    }));

    describe('a long list', () => {
      const many = (count: number) => Array.from({ length: count }, (_, index) => `v${index}`);

      it('shows 30 values as they are', fakeAsync(() => {
        setup('in', many(30));

        expect(chipTexts().length).toBe(30);
        expect(button('Show all 30')).toBeUndefined();
        finish();
      }));

      it('shows the first 24 of 31 and a button for the rest, then Show less', fakeAsync(() => {
        setup('in', many(31));

        expect(chipTexts().length).toBe(24);
        expect(counter()).toContain('31 values');

        button('Show all 31').click();
        settle();
        expect(chipTexts().length).toBe(31);

        button('Show less').click();
        settle();
        expect(chipTexts().length).toBe(24);
        finish();
      }));

      it('tells a screen reader whether the list is open: aria-expanded on Show all and Show less', fakeAsync(() => {
        setup('in', many(31));

        expect(button('Show all 31').getAttribute('aria-expanded')).toBe('false');

        button('Show all 31').click();
        settle();
        expect(button('Show less').getAttribute('aria-expanded')).toBe('true');
        finish();
      }));

      it('moves the focus to the chip that takes the place of the removed 24th one', fakeAsync(() => {
        setup('in', many(40));
        removeButtons()[23].focus();

        press(removeButtons()[23], 'Delete');

        expect(chipTexts().length).toBe(24);
        expect(chipTexts()[23]).toBe('v24');
        expect(document.activeElement).toBe(removeButtons()[23]);
        finish();
      }));

      it('moves the focus to the previous chip after the last one of an open list', fakeAsync(() => {
        setup('in', many(31));
        button('Show all 31').click();
        settle();
        removeButtons()[30].focus();

        press(removeButtons()[30], 'Delete');

        expect(document.activeElement).toBe(removeButtons()[29]);
        finish();
      }));

      it('keeps the hidden chip out of the arrow keys and out of the count', fakeAsync(() => {
        setup('in', many(31));
        removeButtons()[22].focus();

        press(removeButtons()[22], 'End');

        expect(document.activeElement).toBe(removeButtons()[23]);
        expect(removeButtons().length).toBe(24);
        finish();
      }));
    });
  });

  describe('adding values', () => {
    it('adds the comma-separated values on Enter and empties the field', fakeAsync(() => {
      setup('in');
      type('a, b');

      field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      settle();

      expect(values()).toEqual(['a', 'b']);
      expect(field().value).toBe('');
      expect(chipTexts()).toEqual(['a', 'b']);
      expect(counter()).toContain('2 values · 2 added');
      finish();
    }));

    it('says how many values were already in the list', fakeAsync(() => {
      setup('in', ['a']);
      type('a, b, B');

      field().dispatchEvent(new Event('blur'));
      settle();

      expect(values()).toEqual(['a', 'b']);
      expect(counter()).toContain('2 values · 1 added, 2 already in the list');
      expect(live()).toBe('1 added, 2 already in the list.');
      finish();
    }));

    it('says "Nothing added" when every value was already in the list', fakeAsync(() => {
      setup('in', ['a', 'b']);

      paste('a\nB\n');

      expect(values()).toEqual(['a', 'b']);
      expect(counter()).toContain('2 values · Nothing added: 2 already in the list');
      expect(live()).toBe('Nothing added: 2 already in the list.');
      finish();
    }));

    it('drops the note when the values change', fakeAsync(() => {
      setup('in');
      type('a, b');
      field().dispatchEvent(new Event('blur'));
      settle();

      removeButtons()[0].click();
      settle();

      expect(counter()).not.toContain('added');
      finish();
    }));

    it('adds typed text on blur', fakeAsync(() => {
      setup('in');
      type('a, b');

      field().dispatchEvent(new Event('blur'));
      settle();

      expect(values()).toEqual(['a', 'b']);
      finish();
    }));

    it('does nothing for a field with only spaces and commas', fakeAsync(() => {
      setup('in');
      type(' , ');

      field().dispatchEvent(new Event('blur'));
      settle();

      expect(values()).toEqual([]);
      expect(counter()).toBeUndefined();
      finish();
    }));

    it('the label says "Add values" once there are values', fakeAsync(() => {
      setup('in', ['a']);

      expect(el.querySelector('label').textContent).toContain('Add values');
      finish();
    }));
  });

  describe('pasting a list', () => {
    it('adds one value per line, with a trailing line break or Windows line breaks', fakeAsync(() => {
      setup('in');

      const event = paste('Contoso\r\nFabrikam\nNorthwind\n');

      expect(event.defaultPrevented).toBeTrue();
      expect(values()).toEqual(['Contoso', 'Fabrikam', 'Northwind']);
      expect(field().value).toBe('');
      expect(counter()).toContain('3 values · 3 added');
      finish();
    }));

    it('splits cells on tabs and keeps commas inside a value', fakeAsync(() => {
      setup('in');

      paste('Smith, John\tDoe, Jane\n');

      expect(values()).toEqual(['Smith, John', 'Doe, Jane']);
      finish();
    }));

    it('trims the values and skips empty lines and repeats, and tells about the repeats', fakeAsync(() => {
      setup('in', ['b']);

      paste('  a  \n\n\nb\nA\nc\n');

      expect(values()).toEqual(['b', 'a', 'c']);
      expect(counter()).toContain('2 added, 2 already in the list');
      finish();
    }));

    it('keeps the text that was typed before', fakeAsync(() => {
      setup('in');
      type('typed');

      paste('a\nb');

      expect(values()).toEqual(['a', 'b']);
      expect(field().value).toBe('typed');
      finish();
    }));

    it('leaves a paste without a line break or a tab to the field', fakeAsync(() => {
      setup('in');

      const event = paste('a, b');

      expect(event.defaultPrevented).toBeFalse();
      expect(values()).toEqual([]);
      finish();
    }));

    it('adds a pasted list of many values in one change of the tree', fakeAsync(() => {
      setup('in');
      let changes = 0;
      tree.getNodeTree().subscribe(() => changes++);
      changes = 0;

      paste(Array.from({ length: 200 }, (_, index) => `v${index}`).join('\n'));

      expect(values().length).toBe(200);
      expect(changes).toBe(1);
      finish();
    }));
  });

  describe('operators with two values', () => {
    it('look as before: no chips, the old hint and placeholder, and a paste goes into the field', fakeAsync(() => {
      setup('between', ['1', '2']);

      expect(el.querySelector('app-value-chips')).toBeNull();
      expect(counter()).toBeUndefined();
      expect(field().placeholder).toBe('Enter comma-separated values');
      expect(el.textContent).toContain('Enter multiple values separated by commas. Press Enter or tab when done.');
      expect(el.querySelector('label').textContent).toContain('Values');
      expect(paste('5\n6').defaultPrevented).toBeFalse();
      expect(values()).toEqual(['1', '2']);
      finish();
    }));

    it('still add typed values', fakeAsync(() => {
      setup('between');
      type('1, 2');

      field().dispatchEvent(new Event('blur'));
      settle();

      expect(values()).toEqual(['1', '2']);
      finish();
    }));

    it('switch to chips when the operator becomes In', fakeAsync(() => {
      setup('between', ['1', '2']);

      fixture.componentRef.setInput('operator', 'in');
      settle();

      expect(chipTexts()).toEqual(['1', '2']);
      finish();
    }));
  });

  describe('with unparsed edits in the editor', () => {
    beforeEach(() => {
      // The tests below call setup() themselves
    });

    it('Cancel keeps the typed text, adds nothing, and asks once although the dialog blurs the field', fakeAsync(() => {
      setup('in');
      type('a, b');
      editInEditor();

      field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      field().dispatchEvent(new Event('blur'));
      settle();

      expect(dialog.questions.length).toBe(1);
      expect(values()).toEqual([]);
      expect(field().value).toBe('a, b');

      answer('cancel');

      expect(values()).toEqual([]);
      expect(field().value).toBe('a, b');
      finish();
    }));

    it('Discard adds the values once, with the right note, and empties the field', fakeAsync(() => {
      setup('in');
      type('a, b');
      editInEditor();

      field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      field().dispatchEvent(new Event('blur'));
      settle();
      answer('discard');

      expect(dialog.questions.length).toBe(1);
      expect(values()).toEqual(['a', 'b']);
      expect(field().value).toBe('');
      expect(counter()).toContain('2 values · 2 added');
      expect(counter()).not.toContain('already');
      finish();
    }));

    it('a paste asks first, and Cancel adds nothing', fakeAsync(() => {
      setup('in');
      editInEditor();

      paste('a\nb');

      expect(dialog.questions.length).toBe(1);
      expect(values()).toEqual([]);

      answer('cancel');
      expect(values()).toEqual([]);
      finish();
    }));

    it('a paste after Discard adds the values', fakeAsync(() => {
      setup('in');
      editInEditor();

      paste('a\nb');
      answer('discard');

      expect(values()).toEqual(['a', 'b']);
      finish();
    }));

    it('× asks first; Cancel keeps the value and the focus on the button', fakeAsync(() => {
      setup('in', ['a', 'b']);
      editInEditor();
      removeButtons()[0].focus();

      press(removeButtons()[0], 'Delete');

      expect(dialog.questions.length).toBe(1);
      expect(values()).toEqual(['a', 'b']);

      answer('cancel');

      expect(values()).toEqual(['a', 'b']);
      expect(document.activeElement).toBe(removeButtons()[0]);
      finish();
    }));

    it('× after Discard removes the value once and the focus goes to the next chip', fakeAsync(() => {
      setup('in', ['a', 'b']);
      editInEditor();
      removeButtons()[0].focus();

      press(removeButtons()[0], 'Delete');
      answer('discard');

      expect(dialog.questions.length).toBe(1);
      expect(values()).toEqual(['b']);
      expect(document.activeElement).toBe(removeButtons()[0]);
      expect(chipTexts()).toEqual(['b']);
      finish();
    }));

    it('× of the only chip after Discard puts the focus in the field', fakeAsync(() => {
      setup('in', ['a']);
      editInEditor();
      removeButtons()[0].focus();

      press(removeButtons()[0], 'Delete');
      answer('discard');

      expect(values()).toEqual([]);
      expect(document.activeElement).toBe(field());
      finish();
    }));

    it('Remove all asks first; Cancel keeps the values, Discard removes them and focuses the field', fakeAsync(() => {
      setup('in', ['a', 'b']);
      editInEditor();

      button('Remove all').click();
      settle();
      expect(dialog.questions.length).toBe(1);
      expect(values()).toEqual(['a', 'b']);
      answer('cancel');
      expect(values()).toEqual(['a', 'b']);

      button('Remove all').click();
      settle();
      answer('discard');

      expect(dialog.questions.length).toBe(2);
      expect(values()).toEqual([]);
      expect(document.activeElement).toBe(field());
      finish();
    }));
  });

  describe('the error of the values', () => {
    const message = () => el.querySelector('app-field-error p')?.textContent.trim() ?? '';
    const floatField = () => el.querySelector('app-float-field');

    it('waits for the user to leave the group after a removal, and shows then', fakeAsync(() => {
      setup('in', ['a']);
      field().focus();
      removeButtons()[0].click();
      settle();
      tick(100);
      settle();
      expect(message()).toBe('');

      field().blur();
      settle();
      tick(100);
      settle();

      expect(message()).toContain("needs at least one value");
      finish();
    }));

    it('a move inside the group is not leaving', fakeAsync(() => {
      setup('in', ['a', 'b']);
      field().focus();

      removeButtons()[0].focus();
      settle();
      press(removeButtons()[0], 'Delete');
      press(removeButtons()[0], 'Delete');
      tick(100);
      settle();

      expect(values()).toEqual([]);
      expect(document.activeElement).toBe(field());
      expect(message()).toBe('');
      finish();
    }));

    it('counts the field, the chips and Remove all as one group', fakeAsync(() => {
      setup('in', ['a', 'b']);
      const reveal = spyOn(errors, 'reveal');
      field().focus();

      removeButtons()[0].focus();
      button('Remove all').focus();
      settle();
      expect(reveal).not.toHaveBeenCalled();

      (document.activeElement as HTMLElement).blur();
      settle();
      expect(reveal).toHaveBeenCalledOnceWith(VALUES_FIELD);
      finish();
    }));

    it('shows at once after a mouse removal while the focus is outside the group', fakeAsync(() => {
      setup('in', ['a']);
      const outside = document.createElement('input');
      document.body.appendChild(outside);
      outside.focus();

      removeButtons()[0].click();
      settle();
      tick(100);
      settle();

      expect(message()).toContain("needs at least one value");
      outside.remove();
      finish();
    }));

    it('marks the field red and keeps the chips neutral', fakeAsync(() => {
      setup('in', ['a']);
      const outside = document.createElement('input');
      document.body.appendChild(outside);
      outside.focus();
      removeButtons()[0].click();
      settle();
      tick(100);
      settle();

      expect(floatField().classList).toContain('fl-invalid');
      expect(field().getAttribute('aria-invalid')).toBe('true');
      expect(el.querySelector('app-value-chips')).toBeNull();
      outside.remove();
      finish();
    }));

    it('a paste does not show the error, and it goes when the values are enough', fakeAsync(() => {
      setup('in');
      paste('a\nb');
      tick(100);
      settle();

      expect(message()).toBe('');
      expect(floatField().classList).not.toContain('fl-invalid');
      finish();
    }));
  });

  // These two come from PER-138
  describe('the Clear button', () => {
    it('discards typed values instead of committing them', fakeAsync(() => {
      setup('in');
      field().focus();
      field().value = 'a, b';
      field().dispatchEvent(new Event('input'));
      fixture.detectChanges();

      const clear = el.querySelector('button') as HTMLButtonElement;
      // A real mousedown moves focus (and so fires blur) unless it is default-prevented
      const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
      clear.dispatchEvent(down);
      expect(down.defaultPrevented).toBeTrue();
      clear.click();
      fixture.detectChanges();

      expect(values()).toEqual([]);
      expect(field().value).toBe('');
      finish();
    }));

    it('is not what commits: typed values still commit on blur', fakeAsync(() => {
      setup('in');
      field().value = 'a, b';
      field().dispatchEvent(new Event('input'));
      field().dispatchEvent(new Event('blur'));
      fixture.detectChanges();

      expect(values().length).toBe(2);
      finish();
    }));
  });
});
