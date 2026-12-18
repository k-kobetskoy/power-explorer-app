import { ChangeDetectorRef, DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl } from '@angular/forms';
import { Observable, of } from 'rxjs';
import { debounceTime, distinctUntilChanged, filter, map, switchMap } from 'rxjs/operators';
import { IAttributeData } from '../../../models/constants/attribute-data';
import { QueryNode } from '../../../models/query-node';

export interface AttributeBindingOptions<T> {
  /** Attribute value to control value. Receives null when the node has no such attribute. */
  fromModel?: (value: string | null) => T;
  toModel?: (value: T) => string;
  /** Returning false keeps a control value out of the node. */
  canWrite?: (value: T) => boolean;
  /** Delay of the writes to the node, in milliseconds. */
  debounce?: number;
  /** Marked after the control follows the node, as no value event tells the view. */
  changeDetector?: ChangeDetectorRef;
}

/**
 * Binds a control to an attribute of a node, both ways, until the owner is destroyed.
 * The control follows the node without emitting, so following never writes back.
 */
export function bindControlToAttribute<T = string>(
  control: AbstractControl,
  node: QueryNode,
  attributeData: IAttributeData,
  destroyRef: DestroyRef,
  options: AttributeBindingOptions<T> = {}
): void {
  const fromModel = options.fromModel ?? ((value: string | null) => value as unknown as T);
  const toModel = options.toModel ?? ((value: T) => value as unknown as string);

  node.attributes$.pipe(
    map(attributes => attributes.find(attribute => attribute.editorName === attributeData.EditorName)),
    distinctUntilChanged(),
    switchMap(attribute => attribute ? attribute.value$.pipe(map(value => ({ value }))) : of(null)),
    takeUntilDestroyed(destroyRef)
  ).subscribe(state => {
    // An empty control already shows a missing attribute
    if (!state && !control.value) {
      return;
    }

    const value = fromModel(state ? state.value : null);
    if (value !== control.value) {
      control.setValue(value, { emitEvent: false });
      options.changeDetector?.markForCheck();
    }
  });

  // No distinctUntilChanged: the node also changes the control (without an event),
  // so a value equal to the last emitted one can still be a change
  // Completing before the debounce flushes the pending value when the owner is destroyed
  const changes$: Observable<T> = options.debounce
    ? control.valueChanges.pipe(takeUntilDestroyed(destroyRef), debounceTime(options.debounce))
    : control.valueChanges.pipe(takeUntilDestroyed(destroyRef));

  let nodeRemoved = false;
  node.destroyed$.subscribe({ complete: () => nodeRemoved = true });

  changes$.pipe(
    filter(value => !nodeRemoved && (!options.canWrite || options.canWrite(value)))
  ).subscribe(value => node.setAttribute(attributeData, toModel(value)));
}

/** The first validation error of one attribute of the node; empty while it is valid or missing. */
export function attributeError$(node: QueryNode, attributeData: IAttributeData, destroyRef: DestroyRef): Observable<string> {
  return node.attributes$.pipe(
    map(attributes => attributes.find(attribute => attribute.editorName === attributeData.EditorName)),
    distinctUntilChanged(),
    switchMap(attribute => attribute ? attribute.validationResult$.pipe(map(result => result.errors?.[0] ?? '')) : of('')),
    takeUntilDestroyed(destroyRef)
  );
}
