import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideIcons } from '@ng-icons/core';
import { lucideX } from '@ng-icons/lucide';
import { BrnDialogRef } from '@spartan-ng/brain/dialog';
import { ExternalLinkService } from '../../../../services/external-link.service';
import { AboutDialogComponent } from './about-dialog.component';

describe('AboutDialogComponent', () => {
  let fixture: ComponentFixture<AboutDialogComponent>;
  let openExternalLink: ReturnType<typeof vi.fn>;

  const websiteLink = () => fixture.nativeElement.querySelector('a.website-link') as HTMLAnchorElement;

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
});
