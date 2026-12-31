import { exportFileName, exportText, isExportText, planImport, readExportText } from './saved-query-transfer';
import { CONTOSO, FABRIKAM, imported, saved } from './saved-query-testing';

const file = (queries: unknown, version: unknown = 1) =>
  JSON.stringify({ format: 'power-explorer-saved-queries', version, queries });

let ids = 0;
const newId = () => `new-${++ids}`;

describe('the export file', () => {
  it('brings the queries back without their ids', () => {
    const queries = [saved('Deals', { folder: 'Sales', modifiedAt: 5 }), saved('Users', { environment: null })];

    const read = readExportText(exportText(queries));

    expect(read).toEqual({
      kind: 'queries',
      queries: [
        { name: 'Deals', folder: 'Sales', xml: '<fetch />', environment: CONTOSO, modifiedAt: 5 },
        { name: 'Users', folder: '', xml: '<fetch />', environment: null, modifiedAt: 0 }
      ]
    });
  });

  it('is named by the day', () => {
    expect(exportFileName(new Date(2026, 2, 7, 23, 59))).toBe('power-explorer-queries-2026-03-07.json');
  });

  it('is recognised apart from other files', () => {
    expect(isExportText(exportText([]))).toBe(true);
    expect(isExportText('<fetch />')).toBe(false);
    expect(isExportText('{"format":"other"}')).toBe(false);
  });

  it.each([
    ['text that is not JSON', '<fetch />'],
    ['JSON of another kind', '{"queries":[]}'],
    ['JSON null', 'null'],
    ['no list', file('nothing')],
    ['a version that is not a number', file([], '1')],
    ['an entry that is not an object', file([null])],
    ['a name that is not text', file([{ name: 1, xml: '<fetch />' }])],
    ['an empty name', file([{ name: '  ', xml: '<fetch />' }])],
    ['a name that is too long', file([{ name: 'a'.repeat(101), xml: '<fetch />' }])],
    ['an empty query', file([{ name: 'a', xml: '' }])],
    ['an environment of another shape', file([{ name: 'a', xml: '<fetch />', environment: 'contoso' }])],
    ['one wrong entry among right ones', file([imported('a'), { name: 'b' }])]
  ])('refuses %s', (_name, text) => {
    expect(readExportText(text)).toEqual({ kind: 'not-export' });
  });

  it('refuses a file of a newer version', () => {
    expect(readExportText(file([], 2))).toEqual({ kind: 'newer' });
  });

  it('makes a query of an address that is not Dataverse one of every environment', () => {
    const read = readExportText(file([{ name: 'a', xml: '<fetch />', environment: { url: 'https://evil.example.com', name: 'X' } }]), 9);

    expect(read).toEqual({ kind: 'queries', queries: [{ name: 'a', folder: '', xml: '<fetch />', environment: null, modifiedAt: 9 }] });
  });

  it('writes the address of an environment in one form', () => {
    const environment = { url: 'https://Contoso.api.crm.dynamics.com/main.aspx?x=1', name: ' Contoso ' };

    const read = readExportText(file([{ name: 'a', xml: '<fetch />', environment }]));

    expect(read).toMatchObject({ queries: [{ environment: { url: 'https://contoso.crm.dynamics.com', name: 'Contoso' } }] });
  });
});

describe('planImport', () => {
  it('adds what is new and skips what is the same', () => {
    const existing = [saved('Deals', { folder: 'Sales', xml: 'a\nb' })];

    const plan = planImport(existing, [imported('deals', { folder: 'sales', xml: 'a\r\nb' }), imported('Cases')], 'keep', newId);

    expect(plan.same).toBe(1);
    expect(plan.conflicts).toEqual([]);
    expect(plan.writes.map(query => query.name)).toEqual(['Cases']);
  });

  it('takes the same name of another environment as another query', () => {
    const plan = planImport([saved('Deals')], [imported('Deals', { environment: FABRIKAM }), imported('Deals', { environment: null })],
      'skip', newId);

    expect(plan.writes).toHaveLength(2);
    expect(plan.conflicts).toEqual([]);
  });

  describe('a taken name with another text', () => {
    const existing = [saved('Deals'), saved('Deals (2)')];
    const incoming = [imported('Deals', { xml: '<fetch top="1" />', modifiedAt: 7 })];

    it('can be skipped', () => {
      const plan = planImport(existing, incoming, 'skip', newId);

      expect(plan.conflicts).toEqual(incoming);
      expect(plan.writes).toEqual([]);
    });

    it('can replace the saved one, which keeps its id', () => {
      const plan = planImport(existing, incoming, 'replace', newId);

      expect(plan.writes).toEqual([{ ...existing[0], xml: '<fetch top="1" />', modifiedAt: 7, revision: 2 }]);
    });

    it('can be kept beside it under a free name', () => {
      const plan = planImport(existing, incoming, 'keep', newId);

      expect(plan.writes.map(query => query.name)).toEqual(['Deals (3)']);
    });
  });

  it('writes a folder as it is spelled already', () => {
    const plan = planImport([saved('Deals', { folder: 'Sales' })], [imported('Quotes', { folder: 'SALES' })], 'keep', newId);

    expect(plan.writes[0].folder).toBe('Sales');
  });
});
