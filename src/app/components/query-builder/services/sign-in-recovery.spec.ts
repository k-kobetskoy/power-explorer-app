import { provideHttpClient, withInterceptors, withXhr } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, fakeAsync, flush, tick } from '@angular/core/testing';

import { BehaviorSubject, NEVER, Observable, Subject } from 'rxjs';
import { ACTIVE_ACCOUNT_MODEL, ACTIVE_ENVIRONMENT_MODEL } from 'src/app/models/tokens';
import { EnvironmentModel } from 'src/app/models/environment-model';
import { DesktopAuthService } from 'src/app/services/desktop-auth.service';
import { authHttpInterceptor } from 'src/app/services/auth-http-interceptor.service';
import { AuthProvider } from 'src/app/platform/auth-provider';
import { ConnectionStore } from 'src/app/platform/connection-store';
import { ErrorDialogService } from 'src/app/services/error-dialog.service';
import { NotificationService } from 'src/app/services/notification.service';
import { AttributeData } from '../models/constants/attribute-data';
import { AttributeEntityService } from './entity-services/attribute-entity.service';
import { LinkEntityService } from './entity-services/link-entity.service';
import { BooleanEntityService } from './entity-services/boolean-entity.service';
import { EntityEntityService } from './entity-services/entity-entity.service';
import { PicklistEntityService } from './entity-services/picklist-entity.service';
import { StatusEntityService } from './entity-services/status-entity.service';
import { NodeTreeService } from './node-tree.service';

describe('recovery after a required sign-in', () => {
  const environment: EnvironmentModel = {
    url: 'https://org.crm.dynamics.com',
    apiUrl: 'https://org.crm.dynamics.com',
    friendlyName: 'Test',
    urlName: 'org'
  };
  const entities = {
    value: [{ LogicalName: 'account', DisplayName: {}, EntitySetName: 'accounts' }]
  };

  let signedIn: boolean;
  let prompt$: Subject<boolean>;
  let dialog: jasmine.SpyObj<ErrorDialogService>;
  let http: HttpTestingController;

  beforeEach(() => {
    signedIn = false;
    dialog = jasmine.createSpyObj<ErrorDialogService>('ErrorDialogService', ['showError']);
    dialog.showError.and.callFake(() => {
      prompt$ = new Subject<boolean>();
      return { afterClosed: () => prompt$ } as any;
    });
    const auth = {
      getToken: () => Promise.resolve(signedIn
        ? { success: true, accessToken: 'test-token' }
        : { success: false, loginRequired: true }),
      login: () => {
        signedIn = true;
        return Promise.resolve({ success: true });
      }
    };

    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr(), withInterceptors([authHttpInterceptor])),
        provideHttpClientTesting(),
        { provide: ACTIVE_ENVIRONMENT_MODEL, useValue: new BehaviorSubject(environment) },
        { provide: ACTIVE_ACCOUNT_MODEL, useValue: new BehaviorSubject(null) },
        { provide: AuthProvider, useValue: { ...auth, activeAccountChanged$: NEVER } },
        { provide: ConnectionStore, useValue: { activeChanged$: NEVER } },
        { provide: ErrorDialogService, useValue: dialog },
        { provide: NotificationService, useValue: jasmine.createSpyObj('NotificationService', ['showSuccess', 'showError']) },
      ]
    });
    TestBed.inject(DesktopAuthService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const signIn = () => {
    expect(dialog.showError).toHaveBeenCalledTimes(1);
    prompt$.next(true);
    prompt$.complete();
    tick();
  };

  it('validates the entity name again and fills the entity list', fakeAsync(() => {
    const entity = TestBed.inject(NodeTreeService).getNodeTree().value.root.next;
    entity.setAttribute(AttributeData.Entity.Name, 'account');
    let valid: boolean;
    let listed: string[];
    const nameAttribute = entity.attributes$.value.find(attribute => attribute.editorName === AttributeData.Entity.Name.EditorName);
    nameAttribute.validationResult$.subscribe(result => valid = result.isValid);
    TestBed.inject(EntityEntityService).getEntities().subscribe(list => listed = list.map(item => item.logicalName));
    tick();

    // not answered yet: neither valid nor invalid
    expect(valid).toBeUndefined();
    expect(listed).toBeUndefined();

    signIn();
    http.expectOne(request => request.url.includes('/EntityDefinitions?')).flush(entities);
    tick();

    expect(listed).toEqual(['account']);
    expect(valid).toBeTrue();
    expect(entity.entitySetName$.value).toBe('accounts');

    entity.setAttribute(AttributeData.Entity.Name, 'missing');
    tick();
    expect(valid).toBeFalse();
    flush();
  }));

  const optionRequests: [string, () => Observable<unknown>, object][] = [
    ['picklist options', () => TestBed.inject(PicklistEntityService).getOptions('account', 'a', 'Picklist'), { Options: [] }],
    ['boolean values', () => TestBed.inject(BooleanEntityService).getBooleanValues('account', 'a'), {
      TrueOption: { Value: 1, Label: { UserLocalizedLabel: { Label: 'Yes' } } },
      FalseOption: { Value: 0, Label: { UserLocalizedLabel: { Label: 'No' } } }
    }],
    ['status codes', () => TestBed.inject(StatusEntityService).getStateOrStatusCodeValues('account', 'statecode'), { Options: [] }],
    ['attributes', () => TestBed.inject(AttributeEntityService).getAttributes('account'), {
      value: [{ LogicalName: 'name', DisplayName: {}, AttributeType: 'String' }]
    }],
    ['join attributes', () => TestBed.inject(AttributeEntityService).getJoinAttributes('account'), {
      value: [{ LogicalName: 'accountid', DisplayName: {}, AttributeType: 'Uniqueidentifier' }]
    }],
    ['link entities', () => TestBed.inject(LinkEntityService).getLinkEntities('account'), {
      OneToManyRelationships: [], ManyToOneRelationships: []
    }]
  ];

  optionRequests.forEach(([name, request, response]) => {
    it(`requests ${name} again`, fakeAsync(() => {
      let received: unknown;
      request().subscribe(value => received = value);
      tick();

      // a failed request is no answer: the stream waits instead of giving an empty list
      expect(received).toBeUndefined();

      signIn();
      http.expectOne(() => true).flush(response);

      expect(received).toBeDefined();
    }));
  });
});
