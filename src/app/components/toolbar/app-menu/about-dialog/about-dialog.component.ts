import { Component, ChangeDetectionStrategy } from '@angular/core';
import { BrnDialogRef } from '@spartan-ng/brain/dialog';

import { ExternalLinkService } from '../../../../services/external-link.service';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { HlmDialogTitle } from '@spartan-ng/helm/dialog';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideGlobe } from '@ng-icons/lucide';
import { HlmTooltip } from '@spartan-ng/helm/tooltip';
import { CONTACT_ICONS } from './contact-icons';

const CONTACTS = [
  { name: 'Telegram', icon: 'peContactTelegram', url: 'https://t.me/Artstar99' },
  { name: 'LinkedIn', icon: 'peContactLinkedIn', url: 'https://www.linkedin.com/in/kostiantyn-kobetskyi-11596b251/' },
  { name: 'Email', icon: 'peContactEmail', url: 'mailto:k.kobetskoy@outlook.com' }
];

@Component({
    imports: [
        NgIcon,
        HlmButtonImports,
        HlmDialogTitle,
        HlmTooltip
    ],
    providers: [provideIcons({ lucideGlobe, ...CONTACT_ICONS })],
    selector: 'app-about-dialog',
    templateUrl: './about-dialog.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    styleUrls: ['./about-dialog.component.css']
})
export class AboutDialogComponent {
  readonly websiteUrl = 'https://www.powerexplorer.net';
  readonly licenseUrl = 'https://github.com/k-kobetskoy/power-explorer-app/blob/main/LICENSE';
  readonly contacts = CONTACTS;

  constructor(
    public dialogRef: BrnDialogRef,
    private externalLinkService: ExternalLinkService
  ) {}

  closeDialog(): void {
    this.dialogRef.close();
  }

  openExternalLink(url: string): void {
    this.externalLinkService.openExternalLink(url);
  }

  /** A mail address is left to the link itself */
  openContact(event: Event, url: string): void {
    if (url.startsWith('mailto:')) {
      return;
    }
    event.preventDefault();
    this.openExternalLink(url);
  }
} 