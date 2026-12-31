import { LiveAnnouncer } from '@angular/cdk/a11y';
import { AsyncPipe } from '@angular/common';
import {
  ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, ElementRef, OnInit, inject
} from '@angular/core';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideCheck, lucideCopy } from '@ng-icons/lucide';
import { BrnDialogRef, injectBrnDialogContext } from '@spartan-ng/brain/dialog';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmCheckbox } from '@spartan-ng/helm/checkbox';
import { HlmDialogImports } from '@spartan-ng/helm/dialog';
import { HlmInput } from '@spartan-ng/helm/input';
import { HlmLabel } from '@spartan-ng/helm/label';
import { HlmSpinner } from '@spartan-ng/helm/spinner';
import { BehaviorSubject, Observable, map, of, startWith, switchMap, timer } from 'rxjs';
import { sharedLinkAddress } from '../../../../../shared/share-link';
import { createShare } from './share-api';
import { accountFingerprint, sealQuery } from './share-record';

export interface ShareLinkContext {
  xml: string;
  /** The address of the environment of the tab, offered to go with the query */
  environment: string | null;
  accountId: string | undefined;
}

/** `save-file`: the user takes a file instead of a link */
export type ShareLinkResult = 'save-file';

type ShareLinkView =
  | { step: 'form', creating: boolean, problem: string | null }
  | { step: 'too-large' }
  | { step: 'done', link: string, copied: boolean, until: string, copyFailed?: boolean };

const NOT_CREATED = 'The link was not created: powerexplorer.net did not answer. Try again, or send the query as a file.';
const COPIED_MARK_MS = 2000;

/** Makes a link to the query. Closing it gives up on the request */
@Component({
  selector: 'app-share-link-dialog',
  imports: [AsyncPipe, NgIcon, HlmButtonImports, HlmCheckbox, HlmDialogImports, HlmInput, HlmLabel, HlmSpinner],
  providers: [provideIcons({ lucideCheck, lucideCopy })],
  templateUrl: './share-link-dialog.component.html',
  styleUrls: ['./share-link-dialog.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ShareLinkDialogComponent implements OnInit {
  private readonly dialogRef = inject<BrnDialogRef<ShareLinkResult>>(BrnDialogRef);
  private readonly context = injectBrnDialogContext<ShareLinkContext>();
  private readonly announcer = inject(LiveAnnouncer);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly host: HTMLElement = inject(ElementRef).nativeElement;
  private readonly request = new AbortController();

  readonly environmentHost = this.context.environment && new URL(this.context.environment).host;
  /** Off each time: the address can show whose data the query is for */
  includeEnvironment = false;

  readonly view$ = new BehaviorSubject<ShareLinkView>({ step: 'form', creating: false, problem: null });
  private readonly copies$ = new BehaviorSubject(false);
  readonly copiedMark$: Observable<boolean> = this.copies$.pipe(
    switchMap(copied => copied ? timer(COPIED_MARK_MS).pipe(map(() => false), startWith(true)) : of(false)));

  constructor() {
    inject(DestroyRef).onDestroy(() => this.request.abort());
  }

  async ngOnInit(): Promise<void> {
    if (await sealQuery(this.context.xml) === null) {
      this.show({ step: 'too-large' }, '[data-autofocus]');
    }
  }

  cancel(): void {
    this.dialogRef.close();
  }

  saveToFile(): void {
    this.dialogRef.close('save-file');
  }

  async create(): Promise<void> {
    const view = this.view$.value;
    if (view.step !== 'form' || view.creating) return;
    this.view$.next({ step: 'form', creating: true, problem: null });

    const { xml, environment, accountId } = this.context;
    const sealed = await sealQuery(xml, this.includeEnvironment ? environment! : undefined);
    if (this.request.signal.aborted) return;
    if (!sealed) {
      this.show({ step: 'too-large' }, '[data-autofocus]');
      return;
    }

    const account = accountId ? await accountFingerprint(accountId) : undefined;
    if (this.request.signal.aborted) return;
    const result = await createShare(sealed.data, account, this.request.signal);
    if (this.request.signal.aborted) return;

    switch (result.status) {
      case 'created': {
        const link = sharedLinkAddress({ id: result.id, key: sealed.key });
        const copied = await this.write(link);
        this.show({ step: 'done', link, copied, until: untilText(result.expiresAt) }, copied ? '[data-done]' : '[data-copy]');
        void this.announcer.announce(copied ? 'Link copied' : 'Link created');
        break;
      }
      case 'too-large':
        this.show({ step: 'too-large' }, '[data-autofocus]');
        break;
      case 'limit': {
        const when = result.retryAt ? `after ${clock(result.retryAt)}` : 'tomorrow';
        this.view$.next({
          step: 'form', creating: false,
          problem: `No more links can be created today. Try again ${when}, or send the query as a file.`
        });
        break;
      }
      default:
        this.view$.next({ step: 'form', creating: false, problem: NOT_CREATED });
    }
  }

  async copy(link: string): Promise<void> {
    const copied = await this.write(link);
    const view = this.view$.value;
    if (view.step !== 'done') return;
    this.view$.next({ ...view, copyFailed: !copied });
    this.copies$.next(copied);
    if (copied) void this.announcer.announce('Link copied');
  }

  private write(link: string): Promise<boolean> {
    return navigator.clipboard.writeText(link).then(() => true, () => false);
  }

  // The control that had the focus is gone with the old step
  private show(view: ShareLinkView, focus: string): void {
    this.view$.next(view);
    this.changeDetector.detectChanges();
    this.host.querySelector<HTMLElement>(focus)?.focus();
  }
}

/** `tomorrow, 14:20`, in the time of this computer */
function untilText(expires: Date): string {
  const today = new Date();
  const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
  const day = expires.toDateString() === today.toDateString() ? 'today'
    : expires.toDateString() === tomorrow.toDateString() ? 'tomorrow'
      : expires.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
  return `${day}, ${clock(expires)}`;
}

function clock(time: Date): string {
  return time.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}
