import { Injectable } from '@angular/core';
import { IAttributeValidator } from '../../abstract/i-attribute-validator';
import { ValidationResult } from '../../../validation.service';
import { distinctUntilChanged, map, Observable } from 'rxjs';
import { NodeAttribute } from '../../../../models/node-attribute';

export const ALIAS_RULE_MESSAGE = 'Alias must start with a letter or underscore and contain only letters, digits, underscores and dots.';

/**
 * What Dataverse accepted on a sandbox (PER-209): a letter or `_` first, then letters, digits, `_` and `.`.
 * Hyphen, space, `#`, `$` and non-ASCII letters are rejected (0x80041109). A dot passes, except as the first character.
 */
const ALIAS_PATTERN = /^[A-Za-z_][A-Za-z0-9_.]*$/;

@Injectable({ providedIn: 'root' })

/**
 *  Validates that the alias value is valid.
 */

export class AttributeAliasValueValidatorService implements IAttributeValidator {

  constructor() { }

  validate(attribute: NodeAttribute): Observable<ValidationResult> {
    return attribute.value$.pipe(
      distinctUntilChanged(),
      map(value => {
        const isValid = this.isValidAlias(String(value || ''));
        return {
          isValid,
          errors: isValid ? [] : [ALIAS_RULE_MESSAGE]
        };
      })
    );

  }
  private isValidAlias(value: string): boolean {
    return !value || ALIAS_PATTERN.test(value);
  }
}
