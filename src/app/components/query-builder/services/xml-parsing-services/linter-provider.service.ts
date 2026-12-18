import { Injectable } from '@angular/core';
import { EditorState, Extension, StateEffect } from '@codemirror/state';
import { linter, Diagnostic } from "@codemirror/lint"
import { SkipValidationService } from '../skip-validation.service';
import { readFetchXml } from './fetch-xml-reader';

/** The editor shows a syntax tree that is not finished only for as long as it takes; the linter does not wait for long. */
const LINT_SYNTAX_TREE_TIMEOUT_MS = 500;

/**
 * What the editor linter shows for the text: what the reader found, as editor diagnostics. With
 * `skipValidation` an unknown attribute is a warning, because Parse lets it through.
 */
export function lintFetchXml(state: EditorState, skipValidation: boolean): Diagnostic[] {
  const { diagnostics } = readFetchXml(state, {
    unknownAttributes: skipValidation ? 'warning' : 'error',
    timeoutMs: LINT_SYNTAX_TREE_TIMEOUT_MS
  });
  const docLength = state.doc.length;

  return diagnostics
    .filter(diagnostic => !diagnostic.global)
    .map((diagnostic): Diagnostic => ({
      from: diagnostic.from,
      // A problem with no width (a missing closing tag) is still marked
      to: Math.max(diagnostic.to, Math.min(diagnostic.from + 1, docLength)),
      severity: diagnostic.severity,
      message: diagnostic.message
    }));
}

/** Sent to the editor when the Skip validation switch changes, so the linter runs again on the same text. */
export const skipValidationChanged = StateEffect.define<boolean>();

@Injectable({ providedIn: 'root' })

export class LinterProviderService {

  constructor(private skipValidation: SkipValidationService) { }

  /**
   * The editor linter: what Parse reads from the text, shown in the text. It is the same reader, so the
   * editor and Parse never disagree.
   */
  getLinter(): Extension {
    return linter(view => lintFetchXml(view.state, this.skipValidation.value), {
      needsRefresh: update => update.transactions.some(tr => tr.effects.some(effect => effect.is(skipValidationChanged)))
    });
  }
}
