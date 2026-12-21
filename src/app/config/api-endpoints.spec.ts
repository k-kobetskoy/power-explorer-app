import { API_ENDPOINTS, odataName } from './api-endpoints';
import { AttributeType } from '../components/query-builder/models/constants/dataverse/attribute-types';

describe('API_ENDPOINTS', () => {
  const api = 'https://org.crm.dynamics.com';

  it('doubles a quote and encodes the name, so that it cannot end the string', () => {
    expect(odataName("o'brien")).toBe("o''brien");
    expect(odataName("a') or (b")).toBe("a'')%20or%20(b");
    expect(odataName('a&b#c')).toBe('a%26b%23c');
  });

  it('escapes the names in every builder', () => {
    const name = "x'y";
    const urls = [
      API_ENDPOINTS.attributes.getResourceUrl(api, name),
      API_ENDPOINTS.joinAttributes.getResourceUrl(api, name),
      API_ENDPOINTS.link.getResourceUrl(api, name),
      API_ENDPOINTS.picklist.getResourceUrl(api, name, name, AttributeType.PICKLIST),
      API_ENDPOINTS.boolean.getResourceUrl(api, name, name),
      API_ENDPOINTS.statecode.getResourceUrl(api, name, name),
      API_ENDPOINTS.statuscode.getResourceUrl(api, name, name)
    ];

    for (const url of urls) {
      expect(url).toContain("LogicalName='x''y'");
      expect(url).not.toContain("'x'y'");
    }
  });

  it('asks for the primary key column of every entity and for the N:N relationships of one (PER-88)', () => {
    expect(API_ENDPOINTS.entities.getResourceUrl(api)).toContain('PrimaryIdAttribute');
    expect(API_ENDPOINTS.link.getResourceUrl(api, 'account')).toContain('$expand=OneToManyRelationships,ManyToOneRelationships,ManyToManyRelationships');
  });

  it('chooses the option set type of a picklist per call', () => {
    const url = (type: string) => API_ENDPOINTS.picklist.getResourceUrl(api, 'account', 'a', type);

    expect(url(AttributeType.STATE)).toContain('Microsoft.Dynamics.CRM.StateAttributeMetadata');
    expect(url(AttributeType.PICKLIST)).toContain('Microsoft.Dynamics.CRM.PicklistAttributeMetadata');
    expect(url(AttributeType.STATUS)).toContain('Microsoft.Dynamics.CRM.StatusAttributeMetadata');
    expect(url(AttributeType.MULTI_SELECT_PICKLIST)).toContain('Microsoft.Dynamics.CRM.MultiSelectPicklistAttributeMetadata');
    // a state before it does not leak into the next call
    expect(url(AttributeType.PICKLIST)).toContain('Microsoft.Dynamics.CRM.PicklistAttributeMetadata');
  });

  it('asks the picklist attribute for both its local and its global option set in one request', () => {
    const url = API_ENDPOINTS.picklist.getResourceUrl(api, 'account', 'a', AttributeType.PICKLIST);

    expect(url).toBe(`${api}/api/data/v9.2/EntityDefinitions(LogicalName='account')/Attributes(LogicalName='a')/Microsoft.Dynamics.CRM.PicklistAttributeMetadata?$select=LogicalName&$expand=OptionSet,GlobalOptionSet`);
  });
});
