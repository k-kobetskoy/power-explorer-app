import { JoinColumns } from '../../../entity-services/attribute-entity.service';
import { NO_COLUMNS_LOADED, joinColumnCheck } from './column-name-check';

describe('joinColumnCheck (PER-153)', () => {
  const column = (logicalName: string, attributeType = 'String') => ({ logicalName, displayName: '', attributeType });
  const columns: JoinColumns = {
    usable: [column('contactid', 'Uniqueidentifier'), column('fullname')],
    unsupported: [column('entityimage', 'Virtual'), column('owneridtype', 'EntityName')]
  };

  it('accepts a column that can be joined', () => {
    expect(joinColumnCheck(columns, 'contactid', 'contact').isValid).toBe(true);
  });

  it('says that the name is not a column of the entity when the entity has no such column', () => {
    expect(joinColumnCheck(columns, 'nope', 'contact').errors).toEqual(["'nope' is not a column of contact."]);
    expect(joinColumnCheck(columns, 'CONTACTID', 'contact').errors).toEqual(["'CONTACTID' is not a column of contact."]);
  });

  it('says that the app does not support a join on a column that the entity has but a join does not support', () => {
    const text = (name: string) => joinColumnCheck(columns, name, 'contact').errors;

    expect(text('entityimage')).toEqual(["'entityimage' is a column of contact, but this app does not support joins on its type."]);
    expect(text('owneridtype')).toEqual(["'owneridtype' is a column of contact, but this app does not support joins on its type."]);
    expect(joinColumnCheck(columns, 'entityimage', 'contact').isValid).toBe(false);
  });

  it('says that no columns were loaded, whatever the name, when the entity has none', () => {
    expect(joinColumnCheck({ usable: [], unsupported: [] }, 'contactid', 'contact').errors).toEqual([NO_COLUMNS_LOADED]);
    expect(NO_COLUMNS_LOADED).toBe('No columns loaded');
  });
});
