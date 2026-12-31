import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { BrnAutocompleteSearch } from '@spartan-ng/brain/autocomplete';
import { HlmAutocompleteImports } from '@spartan-ng/helm/autocomplete';
import { AutocompleteFieldDirective } from './autocomplete-field.directive';
import { UnparsedEditsService } from '../../../services/unparsed-edits.service';

@Component({
  imports: [ReactiveFormsModule, HlmAutocompleteImports, AutocompleteFieldDirective],
  template: `
    <hlm-autocomplete-search appAutocompleteField [formControl]="control">
      <hlm-autocomplete-input inputId="field" placeholder="" [showSearch]="false" />
      <hlm-autocomplete-content *hlmAutocompletePortal>
        <div hlmAutocompleteList>
          <hlm-autocomplete-item value="account">account</hlm-autocomplete-item>
          <hlm-autocomplete-item value="contact">contact</hlm-autocomplete-item>
        </div>
      </hlm-autocomplete-content>
    </hlm-autocomplete-search>
  `
})
class HostComponent {
  control = new FormControl<string | null>('account');
}

describe('AutocompleteFieldDirective Escape', () => {
  let fixture: ComponentFixture<HostComponent>;
  let input: HTMLInputElement;

  const settle = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const pressEscape = () =>
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

  beforeEach(async () => {
    fixture = TestBed.createComponent(HostComponent);
    await settle();
    input = fixture.nativeElement.querySelector('input');
  });

  it('keeps the value when Escape is pressed with the list closed', async () => {
    input.blur();
    await settle();
    expect(input.getAttribute('aria-expanded')).toBe('false');

    pressEscape();
    await settle();

    expect(fixture.componentInstance.control.value).toBe('account');
    expect(input.value).toBe('account');
  });

  it('sends the focus to the tree when Escape is pressed with the list closed, and not with the list open', async () => {
    const focusTree = vi.fn().mockName('focusTree');
    TestBed.inject(UnparsedEditsService).focusTree$.subscribe(focusTree);

    input.focus();
    await settle();
    pressEscape();
    expect(focusTree).not.toHaveBeenCalled();

    input.blur();
    await settle();
    pressEscape();
    expect(focusTree).toHaveBeenCalledTimes(1);
  });

  it('keeps the value when Escape is pressed with the list open', async () => {
    input.focus();
    await settle();
    expect(input.getAttribute('aria-expanded')).toBe('true');

    pressEscape();
    await settle();

    expect(fixture.componentInstance.control.value).toBe('account');
  });

  it('still clears the value when the text is erased', async () => {
    input.value = '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();

    expect(fixture.componentInstance.control.value).toBeFalsy();
  });
});

describe('AutocompleteFieldDirective Enter', () => {
  let fixture: ComponentFixture<HostComponent>;
  let input: HTMLInputElement;

  const settle = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  // The key manager of the list reads keyCode
  const press = async (key: 'Enter' | 'ArrowDown' | 'ArrowUp') => {
    const keyCode = { Enter: 13, ArrowUp: 38, ArrowDown: 40 }[key];
    input.dispatchEvent(new KeyboardEvent('keydown', { key, keyCode, bubbles: true, cancelable: true }));
    await settle();
  };
  const option = (name: string) => document.querySelector(`hlm-autocomplete-item[data-value="${name}"]`)!;
  // The browser sends this alone when the list opens or scrolls under a resting pointer
  const comeUnderPointer = async (name: string) => {
    option(name).dispatchEvent(new MouseEvent('mouseenter'));
    await settle();
  };
  const hover = async (name: string) => {
    await comeUnderPointer(name);
    option(name).dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    await settle();
  };
  const type = async (text: string) => {
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
  };
  const value = () => fixture.componentInstance.control.value;

  beforeEach(async () => {
    fixture = TestBed.createComponent(HostComponent);
    await settle();
    input = fixture.nativeElement.querySelector('input');
    input.focus();
    await settle();
  });

  it('takes the typed name over the option under the pointer, whatever its case', async () => {
    await type('CONTACT');
    await hover('account');

    await press('Enter');

    expect(value()).toBe('contact');
  });

  it('takes the option the keys moved to', async () => {
    await press('ArrowDown');
    await press('ArrowDown');

    await press('Enter');

    expect(value()).toBe('contact');
  });

  it('forgets the keys once the text changes', async () => {
    await press('ArrowDown');
    await type('account');
    await hover('contact');

    await press('Enter');

    expect(value()).toBe('account');
  });

  it('takes the highlighted option when the text names none', async () => {
    await type('cont');
    await hover('contact');

    await press('Enter');

    expect(value()).toBe('contact');
  });

  it('highlights an option when the mouse moves onto it, not when the option comes under the pointer', async () => {
    await comeUnderPointer('contact');
    expect(option('contact').hasAttribute('data-highlighted')).toBe(false);

    await hover('contact');
    expect(option('contact').hasAttribute('data-highlighted')).toBe(true);
  });

  it('keeps the typed text when an option only came under the pointer', async () => {
    await type('cont');
    await comeUnderPointer('contact');

    await press('Enter');

    expect(value()).toBe('cont');
  });

  it('keeps the option the keys moved to when another one comes under the pointer', async () => {
    await press('ArrowDown');
    await comeUnderPointer('contact');

    await press('Enter');

    expect(value()).toBe('account');
  });

  // The list is too short to scroll, so the events of a wheel scroll are sent by hand
  const scroll = async () => {
    option('account').parentElement!.dispatchEvent(new Event('scroll'));
    await settle();
  };
  const turnWheelOver = async (target: Element) => {
    const box = target.getBoundingClientRect();
    target.dispatchEvent(new WheelEvent('wheel', { bubbles: true, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 }));
    await scroll();
  };
  const highlighted = () => document.querySelector('hlm-autocomplete-item[data-highlighted]')?.getAttribute('data-value') ?? null;

  it('highlights the option under the pointer after a wheel scroll, also after the keys', async () => {
    await press('ArrowDown');

    await turnWheelOver(option('contact'));

    expect(highlighted()).toBe('contact');
  });

  it('highlights nothing after a wheel scroll that leaves no option under the pointer', async () => {
    await type('cont');
    await hover('contact');

    await turnWheelOver(input);
    await press('Enter');

    expect(value()).toBe('cont');
  });

  it('does not follow the pointer when the list scrolls after a key', async () => {
    await turnWheelOver(option('contact'));
    await press('ArrowUp');

    await scroll();

    expect(highlighted()).toBe('account');
  });

  it('has no highlight from before when it opens again while it is still closing', async () => {
    await hover('contact');
    const search = fixture.debugElement.query(By.directive(BrnAutocompleteSearch)).injector.get(BrnAutocompleteSearch);

    search.close();
    fixture.detectChanges();
    search.open();
    await settle();

    expect(highlighted()).toBeNull();
  });
});
