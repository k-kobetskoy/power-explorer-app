import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideIcons } from '@ng-icons/core';
import { lucideX } from '@ng-icons/lucide';
import { BrnDialogRef } from '@spartan-ng/brain/dialog';
import { ExternalLinkService } from '../../../../services/external-link.service';
import { AboutDialogComponent } from './about-dialog.component';

const TELEGRAM = 'https://t.me/Artstar99';
const LINKEDIN = 'https://www.linkedin.com/in/kostiantyn-kobetskyi-11596b251/';

describe('AboutDialogComponent', () => {
  let fixture: ComponentFixture<AboutDialogComponent>;
  let openExternalLink: ReturnType<typeof vi.fn>;

  const websiteLink = () => fixture.nativeElement.querySelector('a.website-link') as HTMLAnchorElement;
  const contactLinks = () => [...fixture.nativeElement.querySelectorAll('.social-links a')] as HTMLAnchorElement[];
  const contactLink = (name: string) => fixture.nativeElement.querySelector(`.social-links a[aria-label="${name}"]`) as HTMLAnchorElement;

  beforeEach(() => {
    openExternalLink = vi.fn().mockName('ExternalLinkService.openExternalLink');
    TestBed.configureTestingModule({
      imports: [AboutDialogComponent],
      providers: [
        provideIcons({ lucideX }),
        { provide: BrnDialogRef, useValue: { close: vi.fn() } },
        { provide: ExternalLinkService, useValue: { openExternalLink } }
      ]
    });
    fixture = TestBed.createComponent(AboutDialogComponent);
    fixture.detectChanges();
  });

  it('has a real link to the website with an icon', () => {
    expect(websiteLink().getAttribute('href')).toBe('https://www.powerexplorer.net');
    expect(websiteLink().textContent.trim()).toBe('www.powerexplorer.net');
    expect(websiteLink().querySelector('ng-icon svg')).not.toBeNull();
  });

  it('opens the website outside the app and does not follow the link itself', () => {
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });

    websiteLink().dispatchEvent(click);

    expect(openExternalLink).toHaveBeenCalledExactlyOnceWith('https://www.powerexplorer.net');
    expect(click.defaultPrevented).toBe(true);
  });

  it('has a License link to the license file and opens it outside the app', () => {
    const link = fixture.nativeElement.querySelector('a.license-link') as HTMLAnchorElement;
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });

    link.dispatchEvent(click);

    expect(link.textContent.trim()).toBe('License');
    expect(link.getAttribute('href')).toBe('https://github.com/k-kobetskoy/power-explorer-app/blob/main/LICENSE');
    expect(openExternalLink).toHaveBeenCalledExactlyOnceWith('https://github.com/k-kobetskoy/power-explorer-app/blob/main/LICENSE');
    expect(click.defaultPrevented).toBe(true);
  });

  it('has a named link with an address and an icon for every contact', () => {
    const links = contactLinks().map(link => [link.getAttribute('aria-label'), link.getAttribute('href')]);

    expect(links).toEqual([
      ['Telegram', TELEGRAM],
      ['LinkedIn', LINKEDIN],
      ['Email', 'mailto:k.kobetskoy@outlook.com']
    ]);
    for (const link of contactLinks()) {
      expect(link.querySelector('ng-icon[aria-hidden="true"] svg')).not.toBeNull();
    }
  });

  it.each([['Telegram', TELEGRAM], ['LinkedIn', LINKEDIN]])('opens %s outside the app and does not follow the link itself', (name, url) => {
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });

    contactLink(name).dispatchEvent(click);

    expect(openExternalLink).toHaveBeenCalledExactlyOnceWith(url);
    expect(click.defaultPrevented).toBe(true);
  });

  it('leaves the mail link to the system', () => {
    let preventedByTheDialog: boolean | undefined;
    // Runs after the handler of the link, and keeps the test page from following the address
    fixture.nativeElement.addEventListener('click', (event: MouseEvent) => {
      preventedByTheDialog = event.defaultPrevented;
      event.preventDefault();
    });

    contactLink('Email').click();

    expect(preventedByTheDialog).toBe(false);
    expect(openExternalLink).not.toHaveBeenCalled();
  });
});
