import { Dialog } from '@angular/cdk/dialog';
import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { EnvironmentProviders, Provider } from '@angular/core';
import { BrnDialogService } from '@spartan-ng/brain/dialog';
import { BrnOverlayService } from '@spartan-ng/brain/overlay';
import { HlmDialogService } from '@spartan-ng/helm/dialog';
import { LinkRelationMemory } from '../components/query-builder/control-panel/query-forms/link-entity-form/link-relation-memory';
import { FormErrorsFactory } from '../components/query-builder/control-panel/query-forms/shared/form-errors';
import { ActivePaneService } from '../components/query-builder/services/active-pane.service';
import { BuilderCommandsService } from '../components/query-builder/services/builder-commands.service';
import { BuilderUiEventsService } from '../components/query-builder/services/builder-ui-events.service';
import { EditorTextService } from '../components/query-builder/services/editor-text.service';
import { MetadataLoader } from '../components/query-builder/services/entity-services/abstract/metadata-loader';
import { AttributeEntityService } from '../components/query-builder/services/entity-services/attribute-entity.service';
import { BooleanEntityService } from '../components/query-builder/services/entity-services/boolean-entity.service';
import { EntityEntityService } from '../components/query-builder/services/entity-services/entity-entity.service';
import { LinkEntityService } from '../components/query-builder/services/entity-services/link-entity.service';
import { PicklistEntityService } from '../components/query-builder/services/entity-services/picklist-entity.service';
import { StatusEntityService } from '../components/query-builder/services/entity-services/status-entity.service';
import { MetadataSnapshotService } from '../components/query-builder/services/metadata-snapshot.service';
import { QueryChecksService } from '../components/query-builder/services/query-checks.service';
import { QueryActionsService } from '../components/query-builder/services/shortcuts/query-actions.service';
import { ShortcutDispatcherService } from '../components/query-builder/services/shortcuts/shortcut-dispatcher.service';
import { ShortcutHintService } from '../components/query-builder/services/shortcuts/shortcut-hint.service';
import { ShortcutRegistryService } from '../components/query-builder/services/shortcuts/shortcut-registry.service';
import { UnappliedTextService } from '../components/query-builder/services/shortcuts/unapplied-text.service';
import { SkipValidationService } from '../components/query-builder/services/skip-validation.service';
import { TreeValidationService } from '../components/query-builder/services/tree-validation.service';
import { UnparsedEditsService } from '../components/query-builder/services/unparsed-edits.service';
import { XmlExecutorService } from '../components/query-builder/services/xml-executor.service';
import { LinterProviderService } from '../components/query-builder/services/xml-parsing-services/linter-provider.service';
import { XmlParseService } from '../components/query-builder/services/xml-parsing-services/xml-parse.service';
import { QueryStore } from '../components/query-builder/store/query-store';
import { authHttpInterceptor } from '../services/auth-http-interceptor.service';
import { SESSION_ID } from '../services/session-id';
import { CacheStorageService } from '../services/data-sorage/cache-storage.service';
import { ErrorDialogService } from '../services/error-dialog.service';
import { SessionStore } from '../services/session-store';
import { SessionService } from '../services/session.service';
import { NotificationService } from '../services/notification.service';
import { SignInState } from './sign-in-state';
import { TabActivity } from './tab-activity';
import { TabMemory } from './tab-memory';
import { TabAttention } from './tab-attention';
import { TabNotificationService } from './tab-notification.service';
import { TabDialog } from './tab-dialog';
import { TabOverlayService } from './tab-overlays';
import { TabScreen } from './tab-screen';

/**
 * Everything a tab has of its own: the query, the session, the metadata and what works with them. The classes of the
 * app among them are not `providedIn: 'root'`, so one that is missing here fails instead of being shared by the tabs.
 */
export const QUERY_TAB_SERVICES: Provider[] = [
  TabActivity,
  TabScreen,
  // What the tab keeps for the next start
  TabMemory,
  SignInState,
  // What a hidden tab holds back
  TabAttention,
  { provide: NotificationService, useClass: TabNotificationService },

  // The session of the tab
  SessionStore,
  SessionService,
  CacheStorageService,

  // Dialogs opened from the tab get its services
  TabDialog,
  { provide: Dialog, useExisting: TabDialog },
  BrnDialogService,
  HlmDialogService,
  ErrorDialogService,

  // Lists and popovers of the fields, so the tab can close its own
  TabOverlayService,
  { provide: BrnOverlayService, useExisting: TabOverlayService },

  // The query and what changes it
  QueryStore,
  BuilderCommandsService,
  BuilderUiEventsService,
  EditorTextService,
  UnparsedEditsService,
  XmlParseService,
  LinterProviderService,
  SkipValidationService,
  FormErrorsFactory,
  LinkRelationMemory,

  // Metadata and validation
  MetadataLoader,
  AttributeEntityService,
  BooleanEntityService,
  EntityEntityService,
  LinkEntityService,
  PicklistEntityService,
  StatusEntityService,
  MetadataSnapshotService,
  TreeValidationService,
  QueryChecksService,

  // Execution
  XmlExecutorService,

  // Keys
  ActivePaneService,
  QueryActionsService,
  ShortcutDispatcherService,
  ShortcutHintService,
  ShortcutRegistryService,
  UnappliedTextService
];

/**
 * The providers of the injector of a tab. `HttpClient` is `providedIn: 'root'` in Angular: without its own here a tab
 * would send requests through a client that adds no token.
 */
export function provideQueryTab(sessionId: string): (Provider | EnvironmentProviders)[] {
  return [
    { provide: SESSION_ID, useValue: sessionId },
    provideHttpClient(withFetch(), withInterceptors([authHttpInterceptor])),
    ...QUERY_TAB_SERVICES
  ];
}
