import { Component, ChangeDetectionStrategy } from '@angular/core';
import { MatDialogRef, MatDialogModule } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';

import { ExternalLinkService } from '../../../../services/external-link.service';

@Component({
    imports: [MatDialogModule, MatButtonModule, MatIconModule],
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