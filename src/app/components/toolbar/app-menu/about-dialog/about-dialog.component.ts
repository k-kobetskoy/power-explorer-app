import { Component, ChangeDetectionStrategy } from '@angular/core';
import { BrnDialogRef } from '@spartan-ng/brain/dialog';

import { ExternalLinkService } from '../../../../services/external-link.service';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon, provideIcons } from '@ng-icons/core';
import { lucideGlobe } from '@ng-icons/lucide';

@Component({
    imports: [
        NgIcon,
        HlmButtonImports
    ],
    providers: [provideIcons({ lucideGlobe })],
    selector: 'app-about-dialog',
    templateUrl: './about-dialog.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    styleUrls: ['./about-dialog.component.css']
})
export class AboutDialogComponent {
  readonly websiteUrl = 'https://www.powerexplorer.net';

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
} 