import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';

/** The text of the code editor, published by it for the code that runs the text without the query tree. */
@Injectable({ providedIn: 'root' })
export class EditorTextService {
  private readonly textSubject = new BehaviorSubject<string>('');

  readonly text$: Observable<string> = this.textSubject.asObservable();

  get text(): string {
    return this.textSubject.value;
  }

  publish(text: string): void {
    this.textSubject.next(text);
  }
}
