import { COLUMN_ICON_NAMES, cellText, describeColumn, isGuidText } from './result-columns';

describe('result columns', () => {
  describe('describeColumn', () => {
    it('describes a type by its icon, its label and whether it is numeric', () => {
      expect(describeColumn('String', 'name')).toEqual({ icon: 'lucideType', typeLabel: 'Text', numeric: false, tabular: false });
      expect(describeColumn('Memo', 'description').typeLabel).toBe('Multiline text');
      expect(describeColumn('Money', 'revenue')).toEqual({ icon: 'lucideBanknote', typeLabel: 'Currency', numeric: true, tabular: true });
      expect(describeColumn('Boolean', 'donotemail').icon).toBe('lucideToggleLeft');
      expect(describeColumn('DateTime', 'createdon')).toEqual({ icon: 'lucideCalendar', typeLabel: 'Date and time', numeric: false, tabular: true });
      expect(describeColumn('Uniqueidentifier', 'accountid').icon).toBe('lucideKeyRound');
    });

    it('treats every number type as numeric', () => {
      for (const type of ['Integer', 'BigInt', 'Decimal', 'Double']) {
        expect(describeColumn(type, 'x')).toEqual({ icon: 'lucideHash', typeLabel: 'Number', numeric: true, tabular: true });
      }
    });

    it('describes lookups and choices by several types', () => {
      for (const type of ['Lookup', 'Customer', 'Owner']) {
        expect(describeColumn(type, 'x').typeLabel).toBe('Lookup');
      }
      for (const type of ['Picklist', 'State', 'Status', 'MultiSelectPicklist']) {
        expect(describeColumn(type, 'x').typeLabel).toBe('Choice');
      }
    });

    it('compares the type without case', () => {
      expect(describeColumn('MONEY', 'x').typeLabel).toBe('Currency');
      expect(describeColumn('datetime', 'x').typeLabel).toBe('Date and time');
    });

    it('takes a column without a type for a lookup only when it is named like a lookup value', () => {
      expect(describeColumn(undefined, '_parentcustomerid_value').typeLabel).toBe('Lookup');
      expect(describeColumn(undefined, 'name')).toEqual({ icon: null, typeLabel: '', numeric: false, tabular: false });
    });

    it('gives no icon to an unknown type', () => {
      expect(describeColumn('Virtual', 'x').icon).toBeNull();
    });

    it('lists every icon it can name', () => {
      expect(COLUMN_ICON_NAMES.length).toBe(9);
      expect(new Set(COLUMN_ICON_NAMES).size).toBe(9);
    });
  });

  describe('isGuidText', () => {
    it('accepts a GUID in either case', () => {
      expect(isGuidText('0f8fad5b-d9cb-469f-a165-70867728950e')).toBe(true);
      expect(isGuidText('0F8FAD5B-D9CB-469F-A165-70867728950E')).toBe(true);
    });

    it('rejects other text', () => {
      expect(isGuidText('Contoso')).toBe(false);
      expect(isGuidText('0f8fad5b-d9cb-469f-a165-70867728950e extra')).toBe(false);
      expect(isGuidText('')).toBe(false);
      expect(isGuidText(null)).toBe(false);
    });
  });

  describe('cellText', () => {
    const guid = '0f8fad5b-d9cb-469f-a165-70867728950e';
    const lookup = { attributeRawValue: guid, attributeFormattedValue: 'Contoso' };

    it('shows the name of a lookup in plain text with formatted values on, and its GUID in monospace with them off', () => {
      expect(isGuidText(cellText(lookup, true))).toBe(false);
      expect(cellText(lookup, true)).toBe('Contoso');
      expect(isGuidText(cellText(lookup, false))).toBe(true);
    });

    it('shows a GUID column as monospace in both positions', () => {
      const id = { attributeRawValue: guid };
      expect(isGuidText(cellText(id, true))).toBe(true);
      expect(isGuidText(cellText(id, false))).toBe(true);
    });

    it('falls back to the raw value without a formatted one, and to empty text without a cell', () => {
      expect(cellText({ attributeRawValue: 42 }, true)).toBe('42');
      expect(cellText({ attributeRawValue: '' }, true)).toBe('');
      expect(cellText(undefined, true)).toBe('');
    });
  });
});
