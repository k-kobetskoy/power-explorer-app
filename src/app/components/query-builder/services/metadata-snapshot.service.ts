import { Injectable, OnDestroy, inject } from '@angular/core';
import { BehaviorSubject, Observable, Subscription, filter, map, pairwise, take } from 'rxjs';
import { isSameAccount } from 'src/app/services/data-sorage/cache-storage.service';
import { SessionStore } from 'src/app/services/session-store';
import { Lookup, Metadata, MetadataKey, NO_METADATA, metadataKeyId } from '../core/metadata';
import { couldNotCheckMessage } from '../models/could-not-check';
import { requestErrorText } from './request-error-text';
import { AttributeEntityService } from './entity-services/attribute-entity.service';
import { EntityEntityService } from './entity-services/entity-entity.service';
import { LinkEntityService } from './entity-services/link-entity.service';
import { TimeZoneService } from './entity-services/time-zone.service';

const MISSING = { state: 'missing' } as const;

/**
 * The metadata `validate` reads, as snapshots. The lists come from the entity services and are held here, so they
 * are asked for once also with the metadata cache off. A change of the environment, a Reload, a completed sign-in
 * or another account drops all of them, and nothing is asked for again until a caller asks.
 */
@Injectable()
export class MetadataSnapshotService implements OnDestroy {
  private readonly entityService = inject(EntityEntityService);
  private readonly attributeService = inject(AttributeEntityService);
  private readonly linkService = inject(LinkEntityService);
  private readonly timeZoneService = inject(TimeZoneService);

  private readonly lookups = new Map<string, Lookup<unknown>>();
  private readonly requests = new Map<string, Subscription>();
  private readonly snapshots: BehaviorSubject<Metadata>;
  private readonly subscriptions = new Subscription();
  /** Answers that come while the requests are being made go into one snapshot. */
  private requesting = false;

  constructor() {
    const session = inject(SessionStore);
    this.snapshots = new BehaviorSubject(this.takeSnapshot());
    this.subscriptions.add(this.entityService.changes$.subscribe(() => this.reset()));
    // The metadata cache drops its lists for another account, and so must this. A logout clears the account before the
    // environment: nothing is published then, or the lists would be asked for without an account
    this.subscriptions.add(session.account$.pipe(pairwise(), filter(([previous, next]) => !isSameAccount(previous, next)))
      .subscribe(([, next]) => next ? this.reset() : this.drop()));
  }

  get current(): Metadata {
    return this.snapshots.value;
  }

  /** The current snapshot, then a new one after each change. */
  get metadata$(): Observable<Metadata> {
    return this.snapshots.asObservable();
  }

  /** A list that failed is being asked for again. */
  get retrying(): boolean {
    return [...this.requests.keys()].some(id => this.lookups.get(id)?.state === 'failed');
  }

  /** Asks for the lists that were not asked for yet. */
  load(keys: readonly MetadataKey[]): void {
    this.request(keys.filter(key => !this.lookups.has(metadataKeyId(key))));
  }

  /** Asks again for the lists that failed. The failure stays in the snapshot until the answer. */
  retry(keys: readonly MetadataKey[]): void {
    this.request(keys.filter(key => {
      const id = metadataKeyId(key);
      return this.lookups.get(id)?.state === 'failed' && !this.requests.has(id);
    }));
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
    this.requests.forEach(request => request.unsubscribe());
  }

  private request(keys: readonly MetadataKey[]): void {
    if (keys.length === 0 || !this.entityService.hasActiveEnvironment) {
      return;
    }
    let changed = false;
    this.requesting = true;
    for (const key of keys) {
      const id = metadataKeyId(key);
      const before = this.lookups.get(id);
      if (before?.state !== 'failed') {
        this.lookups.set(id, { state: 'loading' });
      }
      // A stream of the loader says nothing while a sign-in is awaited: the lookup stays 'loading'
      const request = this.source(key).pipe(take(1)).subscribe({
        next: data => this.answer(id, { state: 'loaded', data }),
        error: error => this.answer(id, { state: 'failed', message: couldNotCheckMessage(requestErrorText(error)) })
      });
      if (!request.closed) {
        this.requests.set(id, request);
      }
      changed ||= this.lookups.get(id) !== before;
    }
    this.requesting = false;
    if (changed) {
      this.publish();
    }
  }

  private source(key: MetadataKey): Observable<unknown> {
    switch (key.kind) {
      case 'entities':
        return this.entityService.getEntities();
      case 'columns':
        return this.attributeService.getColumns(key.entityName).pipe(map(columns => columns.readable));
      case 'joinColumns':
        return this.attributeService.getJoinColumns(key.entityName);
      case 'hierarchyKeys':
        return this.attributeService.getHierarchyKeys(key.entityName);
      case 'relationships':
        return this.linkService.getLinkEntities(key.entityName);
      case 'dateColumns':
        return this.attributeService.getDateColumns(key.entityName);
      case 'userTimeZone':
        return this.timeZoneService.getUserTimeZone();
    }
  }

  private answer(id: string, lookup: Lookup<unknown>): void {
    this.lookups.set(id, lookup);
    this.requests.delete(id);
    if (!this.requesting) {
      this.publish();
    }
  }

  private reset(): void {
    this.drop();
    this.publish();
  }

  private drop(): void {
    this.requests.forEach(request => request.unsubscribe());
    this.requests.clear();
    this.lookups.clear();
  }

  private publish(): void {
    this.snapshots.next(this.takeSnapshot());
  }

  private takeSnapshot(): Metadata {
    if (!this.entityService.hasActiveEnvironment) {
      return NO_METADATA;
    }
    const lookups = new Map(this.lookups);
    const lookupOf = <T>(key: MetadataKey) => (lookups.get(metadataKeyId(key)) ?? MISSING) as Lookup<T>;
    return {
      entities: () => lookupOf({ kind: 'entities' }),
      columns: entityName => lookupOf({ kind: 'columns', entityName }),
      joinColumns: entityName => lookupOf({ kind: 'joinColumns', entityName }),
      hierarchyKeys: entityName => lookupOf({ kind: 'hierarchyKeys', entityName }),
      relationships: entityName => lookupOf({ kind: 'relationships', entityName }),
      dateColumns: entityName => lookupOf({ kind: 'dateColumns', entityName }),
      userTimeZone: () => lookupOf({ kind: 'userTimeZone' })
    };
  }
}
