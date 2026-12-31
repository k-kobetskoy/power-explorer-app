/**
 * The test driver of the query builder: XML and metadata in, XML, errors and Execute out. The only parity file
 * that knows the query model, so a new model changes this file and leaves the cases alone.
 */
import { HttpBackend, provideHttpClient, withXhr } from '@angular/common/http';
import { EnvironmentProviders, Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { xml } from '@codemirror/lang-xml';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { provideIcons } from '@ng-icons/core';
import { lucidePlay } from '@ng-icons/lucide';
import { NEVER } from 'rxjs';
import { CacheStorageService } from 'src/app/services/data-sorage/cache-storage.service';
import { MetadataCacheSettingsService } from 'src/app/services/metadata-cache-settings.service';
import { NotificationService } from 'src/app/services/notification.service';
import { SessionStore } from 'src/app/services/session-store';
import { sessionOf } from 'src/app/services/session-store.testing';
import { NodeErrors, NodeError } from '../models/node-errors';
import { indexOf } from '../core/tree-index';
import { NODE_TAGS, NODE_TYPES } from '../models/node-types';
import { QueryTreeButtonBlockComponent } from '../query-tree-button-block/query-tree-button-block.component';
import { QueryChecks, QueryChecksService, nodeErrorOf } from '../services/query-checks.service';
import { XmlParseResult, XmlParseService } from '../services/xml-parsing-services/xml-parse.service';
import { EnvironmentName, ErrorsByNode, NodePath, ParityEvent, QUERY, ReportedError, ServerBehaviour } from './case-types';
import { ENVIRONMENT_URLS, FakeDataverse } from './fake-dataverse';
import { queryText } from '../services/query-model-testing';
import { TestNode, testQuery } from '../services/query-testing';

export interface DriverOptions {
  environment?: EnvironmentName;
  server?: ServerBehaviour;
  providers?: (Provider | EnvironmentProviders)[];
}

/** The reason of a failed check is the text of the HTTP client, which is not a rule of the query. */
const COULD_NOT_CHECK = /^(Could not check: ).*/s;

/** Every rule a case table has to cover. */
export function ruleIds(): string[] {
  const attributeRules = NODE_TAGS.flatMap(tag => NODE_TYPES[tag].attributes.flatMap(attribute => attribute.validators ?? []));
  const nodeRules = NODE_TAGS.flatMap(tag => NODE_TYPES[tag].validators);
  return [...new Set<string>([...attributeRules, ...nodeRules, 'requiredNodes'])];
}

/** Every node type with each of its XML attributes, and with `''` for the element itself. */
export function nodeAttributes(): [string, string][] {
  return NODE_TAGS.flatMap(tag => ['', ...NODE_TYPES[tag].attributes.filter(attribute => !attribute.text).map(attribute => attribute.name)]
    .map((attribute): [string, string] => [tag, attribute]));
}

export class BuilderDriver {
  private listed: NodeErrors[] = [];
  private executeOpen = false;

  protected constructor(protected readonly server: FakeDataverse) { }

  /** Configures TestBed, so only one driver can be started in a test. */
  static start(options: DriverOptions = {}): BuilderDriver {
    const driver = new BuilderDriver(BuilderDriver.configure(options));
    TestBed.inject(QueryChecksService).executeErrors$.subscribe(groups => driver.listed = groups);

    const button = TestBed.createComponent(QueryTreeButtonBlockComponent);
    button.detectChanges();
    button.componentInstance.canExecute$.subscribe(open => driver.executeOpen = open);

    return driver;
  }

  protected static configure({ environment = 'main', server = {}, providers = [] }: DriverOptions): FakeDataverse {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr()),
        FakeDataverse,
        { provide: HttpBackend, useExisting: FakeDataverse },
        { provide: SessionStore, useValue: sessionOf(environmentNamed(environment)) },
        { provide: MetadataCacheSettingsService, useValue: { enabled: true, enabled$: NEVER } },
        { provide: NotificationService, useValue: { showError: ignore, showSuccess: ignore, showInfo: ignore, showWarning: ignore } },
        provideIcons({ lucidePlay }),
        ...providers,
      ]
    });

    const fake = TestBed.inject(FakeDataverse);
    fake.behaviour = server;
    return fake;
  }

  /** Replaces the query with the FetchXML, through the real Parse. */
  load(text: string): XmlParseResult {
    const view = new EditorView({ state: EditorState.create({ doc: text, extensions: [xml()] }) });
    const result = TestBed.inject(XmlParseService).parseXmlManually(view);
    view.destroy();
    this.settle();
    return result;
  }

  apply(event: ParityEvent): void {
    if ('server' in event) {
      this.server.behaviour = event.server;
    } else if ('environment' in event) {
      TestBed.inject(SessionStore).setEnvironment(environmentNamed(event.environment));
    } else if ('reload' in event) {
      TestBed.inject(CacheStorageService).reload();
    } else {
      TestBed.inject(SessionStore).announceSignInCompleted();
    }
    this.settle();
  }

  xml(): string {
    return queryText();
  }

  canExecute(): boolean {
    return this.executeOpen;
  }

  /** Every error of every node, the turned-off ones included, and of the query as a whole. */
  errors(): ErrorsByNode {
    const { problems, byNode } = this.checks();
    const result: ErrorsByNode = {};

    const ofQuery = problems.filter(problem => problem.nodeId === null);
    if (ofQuery.length) {
      result[QUERY] = ofQuery.map(problem => report(nodeErrorOf(problem)));
    }

    for (const [id, path] of this.paths()) {
      const ofNode = byNode.get(id)?.problems;
      if (ofNode?.length) {
        result[path] = ofNode.map(problem => report(nodeErrorOf(problem)));
      }
    }

    return result;
  }

  /** The errors that keep the query from running, as Execute lists them. */
  executeErrors(): ErrorsByNode {
    const paths = this.paths();
    return Object.fromEntries(this.listed.map(group => [group.node ? paths.get(group.node.id) : QUERY, group.errors.map(report)]));
  }

  /** The nodes that wait for metadata and have no error to show. */
  checking(): NodePath[] {
    const { byNode } = this.checks();
    return [...this.paths()]
      .filter(([id]) => {
        const checked = byNode.get(id);
        return !checked || (checked.checkingFields.size > 0 && checked.errors.length === 0);
      })
      .map(([, path]) => path)
      .sort();
  }

  takeRequests(): string[] {
    return this.server.takeRequests();
  }

  node(path: NodePath): TestNode {
    const found = [...this.paths()].find(([, other]) => other === path);
    if (!found) {
      throw new Error(`No node at ${path}: ${[...this.paths().values()].join(', ')}`);
    }
    return testQuery().node(found[0]);
  }

  collapsedPaths(): NodePath[] {
    const { collapsedIds } = testQuery().state;
    return [...this.paths()].filter(([id]) => collapsedIds.has(id)).map(([, path]) => path);
  }

  selectedPath(): NodePath {
    return this.paths().get(testQuery().state.selectedId)!;
  }

  /** Answers the requests that wait. */
  settle(): void {
    // Reads a waiting change of the tree first: its requests have to be there to be answered
    TestBed.inject(QueryChecksService).current();
    this.server.answer();
  }

  private checks(): QueryChecks {
    return TestBed.inject(QueryChecksService).current()!;
  }

  /** Nodes by their id, top to bottom, with their place. */
  protected paths(): Map<string, NodePath> {
    const { nodes, parentOf } = indexOf(testQuery().state.tree);
    const paths = new Map<string, NodePath>();
    const siblings = new Map<string, number>();

    for (const node of nodes) {
      const parent = parentOf.get(node.id);
      if (!parent) {
        paths.set(node.id, node.tag);
        continue;
      }

      const under = parentOf.has(parent.id) ? `${paths.get(parent.id)}/` : '';
      const path = `${under}${node.tag}`;
      const index = siblings.get(path) ?? 0;
      siblings.set(path, index + 1);
      paths.set(node.id, index ? `${path}[${index}]` : path);
    }

    return paths;
  }
}

export function report({ message, field, afterLeave, remedy }: NodeError): ReportedError {
  return {
    message: message.replace(COULD_NOT_CHECK, '$1*'),
    ...(field && { field }),
    ...(afterLeave && { afterLeave: true as const }),
    ...(remedy && { remedy }),
  };
}

function environmentNamed(name: EnvironmentName) {
  if (name === 'none') {
    return null;
  }
  const url = ENVIRONMENT_URLS[name];
  return { url, apiUrl: url, friendlyName: name, urlName: name };
}

function ignore(): void {
  // Messages of Parse are not part of what the cases compare
}
