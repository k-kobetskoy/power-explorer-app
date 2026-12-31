import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';

/** The text of the code editor, published by it for the code that runs the text without the query tree. */
@Injectable()
export class EditorTextService {
  private readonly textSubject = new BehaviorSubject<string>('');
  private readonly treeTextSubject = new BehaviorSubject<string>('');
  private lastTreeText = '';
  private restoredText: string | null = null;

  /** Text of an earlier run that was not parsed, until the editor shows it. */
  get restored(): string | null {
    return this.restoredText;
  }

  restore(text: string): void {
    this.restoredText = text;
  }

  takeRestored(): string | null {
    const text = this.restoredText;
    this.restoredText = null;
    return text;
  }

  readonly text$: Observable<string> = this.textSubject.asObservable();
  /** The text of the tree the editor was given last, also when it kept the edits of the user instead. */
  readonly treeText$: Observable<string> = this.treeTextSubject.asObservable();

  get text(): string {
    return this.textSubject.value;
  }

  get treeText(): string {
    return this.lastTreeText;
  }

  publish(text: string): void {
    this.textSubject.next(text);
  }

  /** `show` puts the text in the editor, when the editor takes it. `treeText$` tells only after that. */
  giveTreeText(text: string, show: () => void = () => {}): void {
    this.lastTreeText = text;
    show();
    this.treeTextSubject.next(text);
  }
}
