import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { FloatFieldComponent, isFieldValueFilled } from './float-field.component';

@Component({
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [FloatFieldComponent, ReactiveFormsModule],
  template: `
    <app-float-field label="Name" sub="contact" for="f-name" [pin]="pin">
      <input id="f-name" [formControl]="control" />
    </app-float-field>`,
})
class HostComponent {
  control = new FormControl<unknown>('');
  pin = false;
}

describe('FloatFieldComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  const field = () => fixture.nativeElement.querySelector('app-float-field') as HTMLElement;

  beforeEach(() => {
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('renders a real label tied to the control, with the sub part', () => {
    const label = field().querySelector('label') as HTMLLabelElement;
    expect(label.htmlFor).toBe('f-name');
    expect(label.textContent).toContain('Name');
    expect(label.querySelector('.fl-label-sub')?.textContent).toBe('contact');
  });

  it('is not filled while the control is empty', () => {
    expect(field().classList.contains('fl-filled')).toBe(false);
  });

  it('becomes filled when the control gets a value and empty again on reset', () => {
    host.control.setValue('abc');
    fixture.detectChanges();
    expect(field().classList.contains('fl-filled')).toBe(true);
    host.control.setValue('');
    fixture.detectChanges();
    expect(field().classList.contains('fl-filled')).toBe(false);
  });

  it('counts text typed into the input before the control has a value', () => {
    const input = field().querySelector('input') as HTMLInputElement;
    input.value = 'x';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(field().classList.contains('fl-filled')).toBe(true);
  });

  it('pin keeps the label floated for an empty control', () => {
    host.pin = true;
    fixture.detectChanges();
    expect(field().classList.contains('fl-filled')).toBe(true);
    expect(field().classList.contains('fl-pin')).toBe(true);
  });
});

describe('isFieldValueFilled', () => {
  it('treats empty values as not filled and 0 / false / non-empty arrays as filled', () => {
    expect(isFieldValueFilled(null)).toBe(false);
    expect(isFieldValueFilled(undefined)).toBe(false);
    expect(isFieldValueFilled('')).toBe(false);
    expect(isFieldValueFilled([])).toBe(false);
    expect(isFieldValueFilled(0)).toBe(true);
    expect(isFieldValueFilled(false)).toBe(true);
    expect(isFieldValueFilled([1])).toBe(true);
    expect(isFieldValueFilled({ a: 1 })).toBe(true);
  });
});

describe('FloatFieldComponent without value events', () => {
  it('follows reset / setValue with emitEvent: false in both directions', () => {
    const fixture = TestBed.createComponent(HostComponent);
    const host = fixture.componentInstance;
    const el = () => fixture.nativeElement.querySelector('app-float-field') as HTMLElement;
    host.control.setValue('a', { emitEvent: false });
    fixture.detectChanges();
    expect(el().classList.contains('fl-filled')).toBe(true);
    host.control.reset('', { emitEvent: false });
    fixture.detectChanges();
    expect(el().classList.contains('fl-filled')).toBe(false);
  });
});

describe('FloatFieldComponent typed text', () => {
  it('ignores a DOM value that lags behind the control, counts typed text from the input event only', () => {
    const fixture = TestBed.createComponent(HostComponent);
    const host = fixture.componentInstance;
    const el = fixture.nativeElement.querySelector('app-float-field') as HTMLElement;
    const input = el.querySelector('input') as HTMLInputElement;
    host.control.setValue('name', { emitEvent: false });
    fixture.detectChanges();
    expect(el.classList.contains('fl-filled')).toBe(true);
    // The control becomes empty while the input still shows the old text (as an autocomplete does)
    host.control.setValue('', { emitEvent: false });
    input.value = 'name';
    fixture.detectChanges();
    expect(el.classList.contains('fl-filled')).toBe(false);
    // Typing counts, and a later change of the control value drops it
    input.value = 'ac';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    expect(el.classList.contains('fl-filled')).toBe(true);
    host.control.setValue('x', { emitEvent: false });
    host.control.setValue('', { emitEvent: false });
    fixture.detectChanges();
    expect(el.classList.contains('fl-filled')).toBe(false);
  });
});
