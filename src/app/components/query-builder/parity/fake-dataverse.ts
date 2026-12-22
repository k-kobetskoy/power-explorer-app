import { HttpBackend, HttpErrorResponse, HttpEvent, HttpRequest, HttpResponse } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable, Subscriber } from 'rxjs';
import { RequestNotSentError } from 'src/app/models/request-not-sent-error';
import { RequestKind, ServerAnswer, ServerBehaviour } from './case-types';
import { FakeTable, MAIN_SCHEMA, OTHER_SCHEMA } from './dataverse-schemas';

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

const TABLE_REQUEST = /EntityDefinitions\(LogicalName='([^']*)'\)\/(Attributes\?|OneToManyRelationships\?)/;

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
  if (match) {
    const table = decodeURIComponent(match[1]);
    if (match[2] === 'OneToManyRelationships?') {
      return { kind: 'hierarchyKeys', table };
    }
    return { kind: url.includes('$filter=') ? 'columns' : 'joinColumns', table };
  }
  if (url.includes('/EntityDefinitions?')) {
    return { kind: 'entities', table: '' };
  }
  throw new Error(`The fake Dataverse does not know this request: ${url}`);
}

function bodyFor(url: string, kind: RequestKind, tableName: string): { value: object[] } | undefined {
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

  return {
    value: table.columns.map(column => ({
      LogicalName: column.logicalName,
      DisplayName: {},
      AttributeType: column.attributeType,
      AttributeTypeName: column.typeName ? { Value: column.typeName } : undefined,
      // As in Dataverse, a primary key is readable but not valid for forms
      IsValidForForm: column.logicalName !== table.primaryId,
      IsValidForRead: true,
      AttributeOf: null,
    }))
  };
}
