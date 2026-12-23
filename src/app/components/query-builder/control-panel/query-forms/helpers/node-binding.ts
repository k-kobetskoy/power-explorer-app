import { ChangeDetectorRef, DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl } from '@angular/forms';
import { Command, nodeOf } from '../../../core/command';
import { setAttribute } from '../../../core/field-commands';
import { attributeValue } from '../../../core/model-node';
import { QueryStore } from '../../../store/query-store';

export interface FollowOptions<T> {
  /** Attribute value to control value. Receives undefined when the node has no such attribute. */
  fromModel?: (value: string | undefined) => T;
  /** Marked after the control follows the node, as no value event tells the view. */
  changeDetector?: ChangeDetectorRef;
}

export interface BindOptions<T> extends FollowOptions<T> {
  /** The command for a new value of the control. By default `setAttribute` with the text of the value. */
  command?: (value: T) => Command;
}

/**
 * The link between the form of one node and the store. Make it together with the form: it keeps the epoch of that
 * moment, so that a write that comes after Undo, Redo, reset or Parse is dropped.
 */
export class NodeBinding {
  private readonly epoch: number;

  constructor(private readonly store: QueryStore, readonly nodeId: string, private readonly destroyRef: DestroyRef) {
    // Not `epoch$`: reading `state` first brings in a change that is still waiting
    this.epoch = store.state.epoch;
  }

  /** The value of the attribute now. Undefined when the node or the attribute is not there. */
  value(name: string): string | undefined {
    const node = nodeOf(this.store.state, this.nodeId);
    return node && attributeValue(node, name);
  }

  dispatch(command: Command): void {
    this.store.dispatch(command, { epoch: this.epoch });
  }

  /** The control shows the attribute until the form is destroyed. It does not emit, so it never writes back. */
  follow<T>(control: AbstractControl, name: string, { fromModel, changeDetector }: FollowOptions<T> = {}): void {
    this.store.attribute$(this.nodeId, name).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(attribute => {
      // An empty control already shows a missing attribute
      if (attribute === undefined && !control.value) return;

      const value = fromModel ? fromModel(attribute) : attribute ?? null;
      if (value !== control.value) {
        control.setValue(value, { emitEvent: false });
        changeDetector?.markForCheck();
      }
    });
  }

  /** `follow`, and each change of the control is a command. */
  bind<T = string>(control: AbstractControl, name: string, options: BindOptions<T> = {}): void {
    const command = options.command ?? ((value: T) => setAttribute(this.nodeId, name, String(value ?? '')));

    this.follow(control, name, options);
    control.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(value => this.dispatch(command(value)));
  }
}
