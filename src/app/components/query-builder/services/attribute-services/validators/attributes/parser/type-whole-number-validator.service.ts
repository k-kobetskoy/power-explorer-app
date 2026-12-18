import { Injectable } from '@angular/core';
import { IAttributeValidator } from '../../../abstract/i-attribute-validator';
import { distinctUntilChanged, map, Observable } from 'rxjs';
import { NodeAttribute } from '../../../../../models/node-attribute';
import { ValidationResult } from '../../../../validation.service';

/** The whole-number check shared by the limited (1..max) and the unbounded (1 or more) validators. */
export function wholeNumberError(value: unknown, max?: number): string {
  const text = String(value ?? '').trim();
  if (text === '') return '';
  const valid = /^\d+$/.test(text) && Number(text) >= 1 && (max === undefined || Number(text) <= max);
  if (valid) return '';
  return max === undefined
    ? `Must be a whole number of 1 or more (now "${text}").`
    : `Must be a whole number from 1 to ${max} (now "${text}").`;
}

abstract class WholeNumberValidator implements IAttributeValidator {
  protected abstract readonly max: number | undefined;

  validate(attribute: NodeAttribute): Observable<ValidationResult> {
    return attribute.value$.pipe(
      distinctUntilChanged(),
      map(value => {
        const error = wholeNumberError(value, this.max);
        return { isValid: !error, errors: error ? [error] : [] };
      })
    );
  }
}

/** A whole number from 1 to 5000: top and count of fetch. Empty is valid. */
@Injectable({ providedIn: 'root' })
export class PositiveInteger5000ValidatorService extends WholeNumberValidator {
  protected readonly max = 5000;
}

/** A whole number of 1 or more: page of fetch. Empty is valid. */
@Injectable({ providedIn: 'root' })
export class PositiveIntegerValidatorService extends WholeNumberValidator {
  protected readonly max = undefined;
}
