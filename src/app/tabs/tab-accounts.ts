import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

/** The account of every open tab, for the start screen of a tab to count them */
@Injectable({ providedIn: 'root' })
export class TabAccounts {
  readonly list$ = new BehaviorSubject<{ sessionId: string, accountId: string | undefined }[]>([]);
}
