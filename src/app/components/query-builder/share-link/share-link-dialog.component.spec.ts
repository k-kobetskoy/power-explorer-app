import { LiveAnnouncer } from '@angular/cdk/a11y';
import { DIALOG_DATA } from '@angular/cdk/dialog';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BrnDialogRef } from '@spartan-ng/brain/dialog';
import { openSharedRecord } from './share-record';
import { ShareLinkContext, ShareLinkDialogComponent } from './share-link-dialog.component';

describe('ShareLinkDialogComponent (PER-359)', () => {
  const xml = '<fetch><entity name="account" /></fetch>';
  const environment = 'https://globaldisco.crm.dynamics.com';
  const account = '00000000-0000-0000-0000-000000000001.00000000-0000-0000-0000-000000000002';

  let component: ComponentFixture<ShareLinkDialogComponent>;
  let close: ReturnType<typeof vi.fn>;
  let announce: ReturnType<typeof vi.fn>;
  const spyOnFetch = () => vi.spyOn(window, 'fetch');
  const spyOnCopy = () => vi.spyOn(navigator.clipboard, 'writeText');
  let fetched: ReturnType<typeof spyOnFetch>;
  let copied: ReturnType<typeof spyOnCopy>;

  const page = () => component.nativeElement as HTMLElement;
  const text = () => page().textContent!.replace(/\s+/g, ' ');
  const button = (name: string) => Array.from(page().querySelectorAll<HTMLButtonElement>('button'))
    .find(candidate => candidate.textContent!.trim() === name)!;
  const settled = (wanted: string) => vi.waitFor(() => {
    component.detectChanges();
    expect(text()).toContain(wanted);
  });
  const sent = () => JSON.parse(fetched.mock.calls[0][1]!.body as string);

  async function open(context: Partial<ShareLinkContext> = {}) {
    TestBed.configureTestingModule({
      providers: [
        { provide: BrnDialogRef, useValue: { close, setAriaLabelledBy: vi.fn(), dialogId: 'dialog' } },
        { provide: DIALOG_DATA, useValue: { xml, environment, accountId: account, ...context } },
        { provide: LiveAnnouncer, useValue: { announce } }
      ]
    });
    component = TestBed.createComponent(ShareLinkDialogComponent);
    component.detectChanges();
    await component.whenStable();
  }

  beforeEach(() => {
    close = vi.fn();
    announce = vi.fn().mockResolvedValue(undefined);
    fetched = spyOnFetch().mockImplementation(async () => new Response(
      JSON.stringify({ id: 'Fx7kQ2pA', expiresAt: new Date(Date.now() + 86_400_000).toISOString() }), { status: 201 }));
    copied = spyOnCopy().mockResolvedValue();
  });

  it('makes a link, copies it, and keeps the key off the request', async () => {
    await open();

    button('Create and copy link').click();
    await settled('Link copied');

    const link = page().querySelector<HTMLInputElement>('[data-testid="share-address"]')!.value;
    const [, key] = /^https:\/\/www\.powerexplorer\.net\/q\/Fx7kQ2pA#([A-Za-z0-9_-]{22})$/.exec(link)!;
    expect(copied).toHaveBeenCalledWith(link);
    expect(announce).toHaveBeenCalledWith('Link copied');
    expect(text()).toContain('Works until tomorrow,');
    expect(JSON.stringify(fetched.mock.calls[0])).not.toContain(key);
    expect(sent().account).toMatch(/^[0-9a-f]{64}$/);
    expect(sent().account).not.toContain(account);
    expect(await openSharedRecord(sent().data, key)).toEqual({ xml, environment: null });
  });

  it('adds the environment only when asked, and no account that the tab does not have', async () => {
    await open({ accountId: undefined });
    expect(text()).toContain('globaldisco.crm.dynamics.com. It can show whose data the query is for.');

    page().querySelector<HTMLElement>('hlm-checkbox button')!.click();
    component.detectChanges();
    button('Create and copy link').click();
    await settled('Link copied');

    const [, key] = page().querySelector<HTMLInputElement>('[data-testid="share-address"]')!.value.split('#');
    expect((await openSharedRecord(sent().data, key)).environment!.url).toBe(environment);
    expect('account' in sent()).toBe(false);
  });

  it('offers no environment for a tab without one', async () => {
    await open({ environment: null });

    expect(page().querySelector('hlm-checkbox')).toBeNull();
  });

  it('says that the link was made but not copied', async () => {
    copied.mockRejectedValue(new Error('denied'));
    await open();

    button('Create and copy link').click();

    await settled('Link created');
    expect(announce).toHaveBeenCalledWith('Link created');
  });

  it('says when a repeated copy fails, until one works', async () => {
    await open();
    button('Create and copy link').click();
    await settled('Link copied');

    copied.mockRejectedValueOnce(new Error('denied'));
    button('Copy').click();
    await settled('Could not copy. Select the link and copy it.');
    expect(page().querySelector('[role="alert"]')!.textContent).toContain('Could not copy.');

    button('Copy').click();
    await settled('Copied');
    expect(text()).not.toContain('Could not copy.');
  });

  it('words a full limit and a silent site, and offers a file instead', async () => {
    fetched.mockImplementationOnce(async () => new Response(
      JSON.stringify({ retryAt: new Date(2026, 11, 29, 2, 0).toISOString() }), { status: 429 }));
    await open();

    button('Create and copy link').click();
    await settled('No more links can be created today. Try again after 02:00, or send the query as a file.');

    fetched.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    button('Create and copy link').click();
    await settled('The link was not created: powerexplorer.net did not answer. Try again, or send the query as a file.');

    button('Save to XML file…').click();
    expect(close).toHaveBeenCalledWith('save-file');
  });

  it('offers only a file for a query that is too large for a link', async () => {
    await open({ xml: 'a'.repeat(1_100_000) });

    await settled('This query is too large for a link. Save it to a file and send the file.');
    expect(button('Create and copy link')).toBeUndefined();
    expect(button('Save to XML file…')).toBeDefined();
  });

  it('gives up on the request when it closes, and ignores a second press', async () => {
    let signal: AbortSignal | undefined;
    fetched.mockImplementation((_, init) => {
      signal = init!.signal!;
      return new Promise<Response>(vi.fn());
    });
    await open();

    const create = button('Create and copy link');
    create.click();
    component.detectChanges();
    expect(create.getAttribute('aria-disabled')).toBe('true');
    expect(create.disabled).toBe(false);
    create.click();
    await vi.waitFor(() => expect(signal).toBeDefined());

    component.destroy();

    expect(signal!.aborted).toBe(true);
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(copied).not.toHaveBeenCalled();
  });
});
