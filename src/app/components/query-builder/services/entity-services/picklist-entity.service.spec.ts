import { picklistOptions } from './picklist-entity.service';

describe('picklistOptions', () => {
  const option = (Value: number, Label: string) => ({ Value, Label: { LocalizedLabels: [], UserLocalizedLabel: { Label, LanguageCode: 1033 } } as any });

  it('reads the options of a local choice', () => {
    expect(picklistOptions({ OptionSet: { Options: [option(1, 'Open')] }, GlobalOptionSet: null }))
      .toEqual([{ value: 1, label: 'Open' }]);
  });

  it('reads the options of a global choice, whose OptionSet is null', () => {
    expect(picklistOptions({ OptionSet: null, GlobalOptionSet: { Options: [option(2, 'High'), option(3, 'Low')] } }))
      .toEqual([{ value: 2, label: 'High' }, { value: 3, label: 'Low' }]);
  });

  it('falls back to the global set when the local one has no options', () => {
    expect(picklistOptions({ OptionSet: { Options: [] }, GlobalOptionSet: { Options: [option(2, 'High')] } }))
      .toEqual([{ value: 2, label: 'High' }]);
  });

  it('gives an empty list when both sets are empty or missing', () => {
    expect(picklistOptions({ OptionSet: { Options: [] }, GlobalOptionSet: { Options: null } })).toEqual([]);
    expect(picklistOptions({ OptionSet: null, GlobalOptionSet: null })).toEqual([]);
    expect(picklistOptions({})).toEqual([]);
  });

  it('survives a response without a body', () => {
    expect(picklistOptions(null)).toEqual([]);
    expect(picklistOptions(undefined!)).toEqual([]);
  });
});
