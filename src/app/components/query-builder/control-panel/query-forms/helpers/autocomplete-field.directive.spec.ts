import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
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
    const focusTree = jasmine.createSpy('focusTree');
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
