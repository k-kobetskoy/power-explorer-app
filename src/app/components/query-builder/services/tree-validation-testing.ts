/**
 * The new side of the parity tests, next to parity/builder-driver.ts for the old one: the same XML and events in,
 * the same kind of outcome out. Only for specs.
 */
import { HttpBackend, provideHttpClient, withXhr } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { CacheStorageService } from 'src/app/services/data-sorage/cache-storage.service';
import { MetadataCacheSettingsService } from 'src/app/services/metadata-cache-settings.service';
import { NotificationService } from 'src/app/services/notification.service';
import { SessionStore } from 'src/app/services/session-store';
import { sessionOf } from 'src/app/services/session-store.testing';
import { IdSource, ModelNode } from '../core/model-node';
import { parse } from '../core/parse';
import { indexOf } from '../core/tree-index';
import { Problem, Validation } from '../core/validate';
import { BuilderDriver } from '../parity/builder-driver';
import { EnvironmentName, ErrorsByNode, ParityEvent, QUERY, ReportedError, ServerAnswer, ServerBehaviour } from '../parity/case-types';
import { ENVIRONMENT_URLS, FakeDataverse } from '../parity/fake-dataverse';
import { TreeValidationService } from './tree-validation.service';

export interface Outcome {
  errors: [string, ReportedError[]][];
  executeErrors: [string, ReportedError[]][];
  checking: string[];
  canExecute: boolean;
}

/** The reason of a failed check is the text of the HTTP client, which is not a rule of the query. */
const COULD_NOT_CHECK = /^(Could not check: ).*/s;

export const newIds = (): IdSource => {
  let last = 0;
  return () => `n${++last}`;
};

export function treeOf(name: string, xml: string, newId: IdSource = newIds()): ModelNode {
  const parsed = parse(xml, { newId });
  if ('errors' in parsed) {
    throw new Error(`${name}: ${parsed.errors.map(error => error.message).join(' ')}`);
  }
  return parsed.tree;
}

/** Nodes by their place, as the parity driver names them. */
export function pathsOf(tree: ModelNode): Map<string, string> {
  const { nodes, parentOf } = indexOf(tree);
  const paths = new Map<string, string>();
  const siblings = new Map<string, number>();

  for (const node of nodes) {
    const parent = parentOf.get(node.id);
    if (!parent) {
      paths.set(node.id, node.tag);
      continue;
    }
    const path = `${parentOf.has(parent.id) ? `${paths.get(parent.id)}/` : ''}${node.tag}`;
    const number = siblings.get(path) ?? 0;
    siblings.set(path, number + 1);
    paths.set(node.id, number ? `${path}[${number}]` : path);
  }

  return paths;
}

export function outcomeOf(tree: ModelNode, { problems, checking }: Validation): Outcome {
  const paths = pathsOf(tree);

  const byNode = (listed: readonly Problem[]): [string, ReportedError[]][] => {
    const groups = new Map<string, ReportedError[]>();
    for (const { nodeId, field, message, afterLeave, remedy } of listed) {
      const path = nodeId === null ? QUERY : paths.get(nodeId)!;
      const group = groups.get(path) ?? [];
      group.push({
        message: message.replace(COULD_NOT_CHECK, '$1*'),
        ...(field && { field }), ...(afterLeave && { afterLeave }), ...(remedy && { remedy })
      });
      groups.set(path, group);
    }
    return [...groups];
  };

  return {
    errors: byNode(problems),
    executeErrors: byNode(problems.filter(problem => !problem.off && !problem.consequence)),
    checking: [...new Set(checking.map(({ nodeId }) => paths.get(nodeId)!))].sort(),
    canExecute: problems.every(problem => problem.off) && checking.every(check => check.off)
  };
}

export function oldOutcomeOf(driver: BuilderDriver): Outcome {
  const entries = (errors: ErrorsByNode) => Object.entries(errors);

  return {
    errors: entries(driver.errors()),
    executeErrors: entries(driver.executeErrors()),
    checking: driver.checking(),
    canExecute: driver.canExecute()
  };
}

interface FakeInternals {
  waiting: unknown[];
  respond(call: unknown, answer: ServerAnswer): void;
}

/**
 * Whether some request has no answer yet, on either side: it waits, or it was not sent because of a sign-in and
 * nothing has asked again since. Call `beforeEvent` for each event.
 */
export function watchAnswers(): { unanswered(): boolean; beforeEvent(event: ParityEvent): void } {
  const server = TestBed.inject(FakeDataverse) as unknown as FakeInternals;
  const respond = server.respond.bind(server);
  let refused = false;
  server.respond = (call, answer) => {
    refused ||= answer === 'signIn';
    respond(call, answer);
  };

  return {
    unanswered: () => refused || server.waiting.length > 0,
    beforeEvent: event => {
      if (!('server' in event)) {
        refused = false;
      }
    }
  };
}

export class NewDriver {
  private readonly trees = new Subject<ModelNode>();
  private readonly newId = newIds();
  private tree: ModelNode;
  private validation: Validation;

  private constructor(private readonly server: FakeDataverse) { }

  /** Configures TestBed, so only one driver can be started in a test. */
  static start({ environment = 'main', server = {} }: { environment?: EnvironmentName; server?: ServerBehaviour } = {}): NewDriver {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr()),
        FakeDataverse,
        { provide: HttpBackend, useExisting: FakeDataverse },
        { provide: SessionStore, useValue: sessionOf(environmentNamed(environment)) },
        { provide: MetadataCacheSettingsService, useValue: { enabled: true } },
        { provide: NotificationService, useValue: {} }
      ]
    });

    const fake = TestBed.inject(FakeDataverse);
    fake.behaviour = server;
    const driver = new NewDriver(fake);
    TestBed.inject(TreeValidationService).validate$(driver.trees).subscribe(validation => driver.validation = validation);
    return driver;
  }

  load(xml: string): void {
    this.tree = treeOf(xml, xml, this.newId);
    this.trees.next(this.tree);
    this.server.answer();
  }

  /** A change of the tree, as a command of the user would make it. */
  edit(change: (tree: ModelNode) => ModelNode): void {
    this.tree = change(this.tree);
    this.trees.next(this.tree);
    this.server.answer();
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
    this.server.answer();
  }

  outcome(): Outcome {
    return outcomeOf(this.tree, this.validation);
  }

  result(): Validation {
    return this.validation;
  }

  takeRequests(): string[] {
    return this.server.takeRequests();
  }
}

function environmentNamed(name: EnvironmentName) {
  if (name === 'none') {
    return null;
  }
  const url = ENVIRONMENT_URLS[name];
  return { url, apiUrl: url, friendlyName: name, urlName: name };
}
