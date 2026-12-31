import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { SessionStore } from 'src/app/services/session-store';
import { sessionOf } from 'src/app/services/session-store.testing';
import { LinkEntityResponseModel } from 'src/app/models/incoming/link/link-entity-response-model';
import { LinkEntityService } from './link-entity.service';

describe('LinkEntityService (PER-88)', () => {
  const envUrl = 'https://test.example.invalid';
  let service: LinkEntityService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        { provide: SessionStore, useValue: sessionOf({ url: envUrl, apiUrl: envUrl, friendlyName: 'Test', urlName: 'test' }) },
      ]
    });
    service = TestBed.inject(LinkEntityService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('asks for the N:N relationships next to the other two, and reads them', () => {
    let result!: LinkEntityResponseModel;
    service.getLinkEntities('account').subscribe(model => result = model);

    const request = http.expectOne(candidate => candidate.url.startsWith(`${envUrl}/api/data/v9.2/EntityDefinitions`));
    expect(request.request.url).toContain('$expand=OneToManyRelationships,ManyToOneRelationships,ManyToManyRelationships');
    request.flush({
      LogicalName: 'account',
      OneToManyRelationships: [],
      ManyToOneRelationships: [],
      ManyToManyRelationships: [{
        SchemaName: 'accountleads_association', IntersectEntityName: 'accountleads',
        Entity1LogicalName: 'account', Entity1IntersectAttribute: 'accountid',
        Entity2LogicalName: 'lead', Entity2IntersectAttribute: 'leadid',
        Entity1NavigationPropertyName: 'accountleads_association'
      }]
    });

    expect(result.LogicalName).toBe('account');
    expect(result.ManyToManyRelationships).toEqual([{
      SchemaName: 'accountleads_association', IntersectEntityName: 'accountleads',
      Entity1LogicalName: 'account', Entity1IntersectAttribute: 'accountid',
      Entity2LogicalName: 'lead', Entity2IntersectAttribute: 'leadid',
      Entity1NavigationPropertyName: 'accountleads_association', Entity2NavigationPropertyName: ''
    }]);
  });

  it('reads a response without N:N relationships as none', () => {
    let result!: LinkEntityResponseModel;
    service.getLinkEntities('contact').subscribe(model => result = model);

    http.expectOne(candidate => candidate.url.startsWith(`${envUrl}/api/data/v9.2/EntityDefinitions`))
      .flush({ LogicalName: 'contact', OneToManyRelationships: [], ManyToOneRelationships: [] });

    expect(result.ManyToManyRelationships).toEqual([]);
  });
});
