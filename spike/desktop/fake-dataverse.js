'use strict';
// PER-230 spike, throwaway. Made-up Dataverse answers for the spike harness. No real data.

const ROWS = Number(process.env.SPIKE_ROWS || 5000);
const L = s => ({ UserLocalizedLabel: { Label: s } });
const COLUMNS = ['accountid', 'name', 'accountnumber', 'telephone1', 'emailaddress1', 'address1_city', 'address1_country', 'websiteurl', 'description', 'industrycode'];

function rows(count) {
  return Array.from({ length: count }, (_, i) => ({
    accountid: `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`,
    name: `Made-up account ${i}`,
    accountnumber: `ACC-${i}`,
    telephone1: `555-${String(i).padStart(7, '0')}`,
    emailaddress1: `contact${i}@example.test`,
    address1_city: `City ${i % 97}`,
    address1_country: `Country ${i % 13}`,
    websiteurl: `https://example.test/${i}`,
    description: `Row ${i}: a made-up description to give the cell some text to render`,
    industrycode: i % 20
  }));
}

/** Returns { status, body } for a request to the made-up environment */
function answer(url) {
  const u = decodeURIComponent(url);
  const entity = /LogicalName='([^']+)'/.exec(u)?.[1] ?? 'account';
  if (/Attributes\?/.test(u)) {
    return { value: COLUMNS.map(n => ({ LogicalName: n, DisplayName: L(n), AttributeType: n === 'accountid' ? 'Uniqueidentifier' : n === 'industrycode' ? 'Integer' : 'String', IsValidForForm: true, IsValidForRead: true, AttributeOf: null })) };
  }
  if (/ManyToMany/.test(u)) {
    return { LogicalName: entity, OneToManyRelationships: [], ManyToOneRelationships: [], ManyToManyRelationships: [] };
  }
  if (/EntityDefinitions\?/.test(u)) {
    return { value: [{ LogicalName: 'account', DisplayName: L('Account'), EntitySetName: 'accounts', PrimaryIdAttribute: 'accountid' }] };
  }
  if (/fetchXml=/i.test(u)) {
    return { value: rows(ROWS) };
  }
  return { value: [] };
}

module.exports = { answer, COLUMNS };
