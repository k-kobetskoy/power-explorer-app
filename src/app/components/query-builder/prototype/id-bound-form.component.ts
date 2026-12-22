// PER-236 prototype. A form bound by node id, keyed by id and epoch.
import { AsyncPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { setAttribute } from './commands';
import { BuilderStore } from './store';

/** `alias` writes on each key; `name` is applied on Enter or blur, as the old name fields are. */
@Component({
  selector: 'app-proto-id-form',
  imports: [ReactiveFormsModule],
  template: `
    <input id="proto-alias" [formControl]="alias" />
    <input id="proto-name" [formControl]="name" (blur)="commitName()" (keydown.enter)="commitName()" />`,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class IdBoundFormComponent implements OnInit {
  private readonly destroyRef = inject(DestroyRef);

  readonly store = input.required<BuilderStore>();
  readonly nodeId = input.required<string>();
  /** A form that is about to be replaced does not apply its text: see the P4 tests. */
  readonly guardEpoch = input(false);
  private epoch = 0;

  readonly alias = new FormControl('', { nonNullable: true });
  readonly name = new FormControl('', { nonNullable: true });

  ngOnInit(): void {
    this.epoch = this.store().state.epoch;
    this.follow(this.alias, 'alias');
    this.follow(this.name, 'name');
    this.alias.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(value => this.store().dispatch(setAttribute(this.nodeId(), 'alias', value)));
  }

  commitName(): void {
    if (this.guardEpoch() && this.store().state.epoch !== this.epoch) return;
    this.store().dispatch(setAttribute(this.nodeId(), 'name', this.name.value));
  }

  private follow(control: FormControl<string>, attribute: string): void {
    this.store().attribute$(this.nodeId(), attribute).pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(value => {
        if (value !== control.value) control.setValue(value, { emitEvent: false });
      });
  }
}

@Component({
  selector: 'app-proto-form-host',
  imports: [AsyncPipe, IdBoundFormComponent],
  template: `
    @if (store().state$ | async; as state) {
      @for (key of [state.selectedId + ':' + state.epoch]; track key) {
        <app-proto-id-form [store]="store()" [nodeId]="state.selectedId" [guardEpoch]="guardEpoch()" />
      }
    }`,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class FormHostComponent {
  readonly store = input.required<BuilderStore>();
  readonly guardEpoch = input(false);
}
