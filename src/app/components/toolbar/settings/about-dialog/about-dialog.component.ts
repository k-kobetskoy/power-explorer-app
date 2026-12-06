import { Component, ChangeDetectionStrategy } from '@angular/core';
import { MatDialogRef, MatDialogModule } from '@angular/material/dialog';

import { ExternalLinkService } from '../../../../services/external-link.service';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';

@Component({
    imports: [
        NgIcon,
        HlmButtonImports,
        MatDialogModule
    ],
    selector: 'app-about-dialog',
    templateUrl: './about-dialog.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrls: ['./about-dialog.component.css']
})
export class AboutDialogComponent {
  constructor(
    public dialogRef: MatDialogRef<AboutDialogComponent>,
    private externalLinkService: ExternalLinkService
  ) {}

  closeDialog(): void {
    this.dialogRef.close();
  }

  openExternalLink(url: string): void {
    this.externalLinkService.openExternalLink(url);
  }
} 