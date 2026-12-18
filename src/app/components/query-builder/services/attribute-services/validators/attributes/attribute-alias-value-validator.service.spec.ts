import { BehaviorSubject } from 'rxjs';
import { AttributeAliasValueValidatorService, ALIAS_RULE_MESSAGE } from './attribute-alias-value-validator.service';
import { NodeAttribute } from '../../../../models/node-attribute';

describe('AttributeAliasValueValidatorService', () => {
  const service = new AttributeAliasValueValidatorService();

  function check(value: string) {
    let result;
    service.validate({ value$: new BehaviorSubject(value) } as unknown as NodeAttribute)
      .subscribe(r => result = r);
    return result;
  }

  it('rejects a leading digit with the rule message', () => {
    expect(check('1x')).toEqual({ isValid: false, errors: [ALIAS_RULE_MESSAGE] });
  });

  it('rejects whitespace with the rule message', () => {
    expect(check('a b')).toEqual({ isValid: false, errors: [ALIAS_RULE_MESSAGE] });
  });

  it('accepts empty and valid values', () => {
    expect(check('')).toEqual({ isValid: true, errors: [] });
    expect(check('x1')).toEqual({ isValid: true, errors: [] });
  });
});
