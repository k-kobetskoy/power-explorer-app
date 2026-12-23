/**
 * The driver on the validation that the app no longer uses, for the specs that compare it with the new one. It is
 * removed together with that validation. Only for specs.
 */
import { TestBed } from '@angular/core/testing';
import { BuilderDriver, DriverOptions, report } from '../parity/builder-driver';
import { ErrorsByNode, NodePath, QUERY } from '../parity/case-types';
import { NodeErrors, errorsOf } from '../models/node-errors';
import { QueryNode } from '../models/query-node';
import { ValidationResult } from '../models/validation-result';
import { NodeTreeService } from './node-tree.service';

export class OldValidationDriver extends BuilderDriver {
  private readonly verdicts = new Map<QueryNode, ValidationResult>();
  private readonly watched = new Set<QueryNode>();
  private groups: NodeErrors[] = [];
  private valid = false;

  static override start(options: DriverOptions = {}): OldValidationDriver {
    const driver = new OldValidationDriver(BuilderDriver.configure(options));
    const nodeTree = TestBed.inject(NodeTreeService);
    nodeTree.errorGroups$.subscribe(groups => driver.groups = groups);
    nodeTree.validationResult$.subscribe(result => driver.valid = result.isValid);
    return driver;
  }

  override canExecute(): boolean {
    return this.valid;
  }

  override errors(): ErrorsByNode {
    const result: ErrorsByNode = {};

    const query = this.groups.find(group => !group.node);
    if (query) {
      result[QUERY] = query.errors.map(report);
    }

    for (const [node, path] of this.paths()) {
      const verdict = this.verdicts.get(node);
      if (verdict?.errors.length) {
        result[path] = errorsOf(verdict).map(report);
      }
    }

    return result;
  }

  override executeErrors(): ErrorsByNode {
    const paths = this.paths();
    return Object.fromEntries(this.groups.map(group => [group.node ? paths.get(group.node) : QUERY, group.errors.map(report)]));
  }

  override checking(): NodePath[] {
    return [...this.paths()]
      .filter(([node]) => {
        const verdict = this.verdicts.get(node);
        return !verdict || (!verdict.isValid && verdict.errors.length === 0);
      })
      .map(([, path]) => path)
      .sort();
  }

  override settle(): void {
    this.watch();
    this.server.answer();
  }

  // Also the turned-off nodes, which the app checks only while their form is open
  private watch(): void {
    for (const node of this.paths().keys()) {
      if (!this.watched.has(node)) {
        this.watched.add(node);
        node.validationResult$.subscribe(verdict => this.verdicts.set(node, verdict));
      }
    }
  }
}
