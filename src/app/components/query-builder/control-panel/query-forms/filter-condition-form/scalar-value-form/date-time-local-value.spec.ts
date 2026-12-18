import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { DateTimeLocalValueAccessor, toDateTimeLocalValue } from './date-time-local-value';

describe('toDateTimeLocalValue', () => {
  it('gives a date alone midnight', () => {
    expect(toDateTimeLocalValue('2026-01-01')).toBe('2026-01-01T00:00');
  });

  it('keeps a local date and time', () => {
    expect(toDateTimeLocalValue('2026-01-01T10:30')).toBe('2026-01-01T10:30');
    expect(toDateTimeLocalValue('2026-01-01T10:30:15')).toBe('2026-01-01T10:30:15');
    expect(toDateTimeLocalValue('2026-01-01T10:30:15.123')).toBe('2026-01-01T10:30:15.123');
    expect(toDateTimeLocalValue('2026-01-01 10:30:15')).toBe('2026-01-01T10:30:15');
  });

  it('drops Z and offsets without converting the time', () => {
    expect(toDateTimeLocalValue('2026-01-01T10:30:00Z')).toBe('2026-01-01T10:30:00');
    expect(toDateTimeLocalValue('2026-01-01T10:30:00+02:00')).toBe('2026-01-01T10:30:00');
    expect(toDateTimeLocalValue('2026-01-01T23:30:00.5-0500')).toBe('2026-01-01T23:30:00.5');
  });

  it('leaves what is no date as it is', () => {
    expect(toDateTimeLocalValue('7')).toBe('7');
    expect(toDateTimeLocalValue('')).toBe('');
    expect(toDateTimeLocalValue(null)).toBe('');
  });
});

@Component({
  imports: [ReactiveFormsModule, DateTimeLocalValueAccessor],
  template: `<input appDateTimeLocal [type]="type" [formControl]="control" />`,
  changeDetection: ChangeDetectionStrategy.OnPush
})
class HostComponent {
  type = 'datetime-local';
  control = new FormControl('');
}

describe('DateTimeLocalValueAccessor', () => {
  function create(value: string, type = 'datetime-local') {
    const fixture: ComponentFixture<HostComponent> = TestBed.createComponent(HostComponent);
    fixture.componentInstance.type = type;
    fixture.componentInstance.control.setValue(value);
    fixture.detectChanges();
    return { fixture, input: fixture.nativeElement.querySelector('input') as HTMLInputElement };
  }

  it('shows the three forms of a date in the input, which would empty them as they are', () => {
    for (const [value, shown] of [
      ['2026-01-01', '2026-01-01T00:00'],
      ['2026-01-01T10:30:00Z', '2026-01-01T10:30'],
      ['2026-01-01T10:30:00+02:00', '2026-01-01T10:30']]) {
      const { input } = create(value);
      expect(input.value).toBe(shown);
    }
  });

  it('does not change the value of the control by showing it', () => {
    const { fixture } = create('2026-01-01');
    expect(fixture.componentInstance.control.value).toBe('2026-01-01');
    expect(fixture.componentInstance.control.dirty).toBeFalse();
  });

  it('writes what the user picks', () => {
    const { fixture, input } = create('2026-01-01');
    input.value = '2026-02-03T04:05';
    input.dispatchEvent(new Event('input'));
    expect(fixture.componentInstance.control.value).toBe('2026-02-03T04:05');
  });

  it('shows the value of other input types as it is', () => {
    const { input } = create('2026-01-01', 'text');
    expect(input.value).toBe('2026-01-01');
  });
});
