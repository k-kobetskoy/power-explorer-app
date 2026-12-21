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

  it('rejects the characters that Dataverse rejects (PER-156)', () => {
    ['a-b', '\u00e4', '#x', 'a$', 'a b', '.x', '1a'].forEach(alias =>
      expect(check(alias)).toEqual({ isValid: false, errors: [ALIAS_RULE_MESSAGE] }, alias));
  });

  it('accepts what Dataverse accepts', () => {
    ['', 'x1', '_x', 'A_1', 'a.b', 'a.', 'x.y.z', 'a..b'].forEach(alias =>
      expect(check(alias)).toEqual({ isValid: true, errors: [] }, alias));
  });
});
