import { Pipe, PipeTransform } from '@angular/core';
import { booleanCode } from '../../../models/constants/value-format';

/** An option of a select: its value and the text of it, under either of the two names the option lists use. */
export interface SelectOption {
  value: unknown;
  name?: string;
  label?: string;
}

/**
 * The itemToString of a select: the text shown in the closed select for a value. The options of a Spartan
 * select exist only while it is open, so without it the select shows the raw value.
 * A value from the query is text while the option values may be numbers, so they are compared as text.
 */
@Pipe({ name: 'optionLabel' })
export class OptionLabelPipe implements PipeTransform {
  transform(options: SelectOption[] | null | undefined, withValue = false, matches = sameOptionValue): (value: unknown) => string {
    return value => {
      const option = options?.find(item => item && matches(item.value, value));
      if (!option) {
        return String(value);
      }
      const text = option.label ?? option.name ?? String(option.value);
      return withValue ? `${text} (${option.value})` : text;
    };
  }
}

/** The isItemEqualToValue of a Boolean select: the same, and `true` and `false` from the XML are the options `1` and `0`. */
export function sameBooleanOptionValue(item: unknown, value: unknown): boolean {
  const code = booleanCode(value);
  return sameOptionValue(item, value) || (code !== undefined && booleanCode(item) === code);
}

/** The isItemEqualToValue of a select whose option values may be numbers while the control holds text. */
export function sameOptionValue(item: unknown, value: unknown): boolean {
  return value !== null && value !== undefined && String(item) === String(value);
}
