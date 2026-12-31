import { HttpBackend, HttpErrorResponse, HttpEvent, HttpRequest, HttpResponse } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, Subscriber } from 'rxjs';
import { RequestNotSentError } from 'src/app/models/request-not-sent-error';
import { RequestKind, ServerAnswer, ServerBehaviour } from './case-types';
import { FakeColumn, FakeTable, LOOKUPS, MAIN_SCHEMA, MANY_TO_MANY, OTHER_SCHEMA } from './dataverse-schemas';

export const ENVIRONMENT_URLS = {
  main: 'https://main.example.invalid',
  other: 'https://other.example.invalid',
};

interface Call {
  url: string;
  kind: RequestKind;
  table: string;
  subscriber: Subscriber<HttpEvent<unknown>>;
}

const TABLE_REQUEST = /EntityDefinitions\(LogicalName='([^']*)'\)(.*)$/;

const TABLE_REQUESTS: [RegExp, RequestKind][] = [
  [/^\/Attributes\?.*\$filter=/, 'columns'],
  [/^\/Attributes\?/, 'joinColumns'],
  [/^\/Attributes\(LogicalName=/, 'options'],
  [/^\/Attributes\/Microsoft\.Dynamics\.CRM\.LookupAttributeMetadata\?/, 'lookupTargets'],
  [/^\/Attributes\/Microsoft\.Dynamics\.CRM\.DateTimeAttributeMetadata\?/, 'dateColumns'],
  [/^\/OneToManyRelationships\?/, 'hierarchyKeys'],
  [/^\?.*ManyToManyRelationships/, 'relationships'],
];

/**
 * The metadata part of the Dataverse Web API, at the HTTP level. Requests wait until `answer` is called, so
 * nothing is answered in the middle of a change of the tree, as with a real server.
 */
@Injectable()
export class FakeDataverse implements HttpBackend {
  behaviour: ServerBehaviour = {};

  private waiting: Call[] = [];
  private sent: string[] = [];

  handle(request: HttpRequest<unknown>): Observable<HttpEvent<unknown>> {
    return new Observable(subscriber => {
      const call: Call = { url: request.urlWithParams, ...parse(request.urlWithParams), subscriber };
      this.waiting.push(call);
      this.sent.push(call.table ? `${call.kind}:${call.table}` : call.kind);
      return () => this.drop(call);
    });
  }

  /** The requests made since the last call, sorted. */
  takeRequests(): string[] {
    const sent = this.sent.sort();
    this.sent = [];
    return sent;
  }

  answer(): void {
    let call = this.nextToAnswer();
    while (call) {
      this.drop(call);
      this.respond(call, this.behaviour[call.kind] ?? 'ok');
      call = this.nextToAnswer();
    }
  }

  private nextToAnswer(): Call | undefined {
    return this.waiting.find(call => this.behaviour[call.kind] !== 'wait');
  }

  private drop(call: Call): void {
    this.waiting = this.waiting.filter(other => other !== call);
  }

  private respond({ url, kind, table, subscriber }: Call, answer: ServerAnswer): void {
    if (answer === 'signIn') {
      subscriber.error(new RequestNotSentError('Sign in to continue', true));
      return;
    }

    const body = answer === 'ok' ? bodyFor(url, kind, table) : undefined;
    if (!body) {
      const status = answer === 'fail' ? 500 : 404;
      subscriber.error(new HttpErrorResponse({ url, status, statusText: 'Server Error' }));
      return;
    }

    subscriber.next(new HttpResponse({ url, status: 200, body }));
    subscriber.complete();
  }
}

function parse(url: string): { kind: RequestKind; table: string } {
  const match = TABLE_REQUEST.exec(url);
  const kind = match && TABLE_REQUESTS.find(([pattern]) => pattern.test(match[2]))?.[1];
  if (kind) {
    return { kind, table: decodeURIComponent(match[1]) };
  }
  if (url.includes('/EntityDefinitions?')) {
    return { kind: 'entities', table: '' };
  }
  throw new Error(`The fake Dataverse does not know this request: ${url}`);
}

function bodyFor(url: string, kind: RequestKind, tableName: string): object | undefined {
  const schema: FakeTable[] = url.startsWith(ENVIRONMENT_URLS.other) ? OTHER_SCHEMA : MAIN_SCHEMA;

  if (kind === 'entities') {
    return {
      value: schema.map(table => ({
        LogicalName: table.logicalName, DisplayName: {}, EntitySetName: table.entitySetName, PrimaryIdAttribute: table.primaryId
      }))
    };
  }

  const table = schema.find(candidate => candidate.logicalName === tableName);
  if (!table) {
    return undefined;
  }

  if (kind === 'hierarchyKeys') {
    return { value: table.hierarchyKeys.map(ReferencedAttribute => ({ ReferencedAttribute })) };
  }
  if (kind === 'relationships') {
    return relationshipsOf(table.logicalName, schema);
  }
  if (kind === 'options') {
    const name = /Attributes\(LogicalName='([^']*)'\)/.exec(url)![1];
    const options = table.columns.find(column => column.logicalName === name)?.options;
    return options && optionsBody(url, options);
  }
  if (kind === 'lookupTargets') {
    return { value: table.columns.filter(column => column.targets).map(column => ({ LogicalName: column.logicalName, Targets: column.targets })) };
  }
  if (kind === 'dateColumns') {
    return {
      value: table.columns.filter(column => column.attributeType === 'DateTime')
        .map(column => ({ LogicalName: column.logicalName, Format: 'DateAndTime', DateTimeBehavior: { Value: 'UserLocal' } }))
    };
  }

  return {
    value: table.columns.map(column => ({
      LogicalName: column.logicalName,
      DisplayName: {},
      AttributeType: column.attributeType,
      AttributeTypeName: column.typeName ? { Value: column.typeName } : undefined,
      // As in Dataverse, a primary key is readable but not valid for forms
      IsValidForForm: column.logicalName !== table.primaryId && !column.attributeOf,
      IsValidForRead: true,
      AttributeOf: column.attributeOf ?? null,
    }))
  };
}

// Only the tables of the environment take part in a relationship
function relationshipsOf(tableName: string, schema: FakeTable[]): object {
  const present = (name: string) => schema.some(table => table.logicalName === name);
  const relationship = ({ schemaName, table, column, target, targetColumn }: typeof LOOKUPS[number]) => ({
    SchemaName: schemaName, ReferencingEntity: table, ReferencingAttribute: column, ReferencedEntity: target, ReferencedAttribute: targetColumn
  });
  const lookups = LOOKUPS.filter(one => present(one.table) && present(one.target));

  return {
    LogicalName: tableName,
    OneToManyRelationships: lookups.filter(one => one.target === tableName).map(relationship),
    ManyToOneRelationships: lookups.filter(one => one.table === tableName).map(relationship),
    ManyToManyRelationships: MANY_TO_MANY.filter(one => one.tables.includes(tableName) && one.tables.every(present)).map(one => ({
      SchemaName: one.schemaName,
      IntersectEntityName: one.intersect,
      Entity1LogicalName: one.tables[0],
      Entity1IntersectAttribute: one.columns[0],
      Entity2LogicalName: one.tables[1],
      Entity2IntersectAttribute: one.columns[1],
    }))
  };
}

function optionsBody(url: string, options: NonNullable<FakeColumn['options']>): object {
  const [first, ...rest] = options.map(([Value, label]) => ({ Value, Label: { UserLocalizedLabel: { Label: label } } }));

  if (url.includes('BooleanAttributeMetadata')) {
    return { TrueOption: first, FalseOption: rest[0] };
  }
  if (url.includes('StateAttributeMetadata') || url.includes('StatusAttributeMetadata')) {
    return { Options: [first, ...rest] };
  }
  return { OptionSet: { Options: [first, ...rest] } };
}
