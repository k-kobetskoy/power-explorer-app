import { Component, ChangeDetectionStrategy } from '@angular/core';
import { BrnDialogRef } from '@spartan-ng/brain/dialog';

import { ExternalLinkService } from '../../../../services/external-link.service';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';

@Component({
    imports: [
        NgIcon,
        HlmButtonImports
    ],
    selector: 'app-about-dialog',
    templateUrl: './about-dialog.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    styleUrls: ['./about-dialog.component.css']
})
export class AboutDialogComponent {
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