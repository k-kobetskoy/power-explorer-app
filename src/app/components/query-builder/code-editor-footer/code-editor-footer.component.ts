import { Component, EventEmitter, OnInit, Output, ViewEncapsulation, NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HlmButtonImports } from '@spartan-ng/helm/button';
import { NgIcon } from '@ng-icons/core';

@Component({
  selector: 'app-code-editor-footer',
  templateUrl: './code-editor-footer.component.html',
  styleUrls: ['./code-editor-footer.component.css'],
  encapsulation: ViewEncapsulation.None,
  standalone: true,
  imports: [
        NgIcon,
        HlmButtonImports,
        CommonModule
    ]
})
export class CodeEditorFooterComponent implements OnInit {

  @Output() onParse: EventEmitter<void> = new EventEmitter<void>();
  @Output() onValidate: EventEmitter<void> = new EventEmitter<void>();
  constructor() { }

  ngOnInit() {
  }
}
