/**
 * One edit of a form, from the write into the tree to the new text in the editor. It uses only what the app had
 * before NDM 2.2 too, so it runs on both sides of that change. Prints the times, asserts that the text arrived.
 */
import { TestBed } from '@angular/core/testing';
import { xml } from '@codemirror/lang-xml';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { provideIcons } from '@ng-icons/core';
import { lucideArrowLeftRight } from '@ng-icons/lucide';
import { filter, firstValueFrom } from 'rxjs';
import { AttributeData } from '../models/constants/attribute-data';
import { EditorTextService } from '../services/editor-text.service';
import { NodeTreeService } from '../services/node-tree.service';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
import { QueryChecksService } from '../services/query-checks.service';
import { generateFetchXml } from '../services/xml-parsing-services/generate-fetch-xml';
import { XmlParseService } from '../services/xml-parsing-services/xml-parse.service';
import { CodeEditorComponent } from './code-editor.component';

const WARMUP = 5;
const SAMPLES = 30;

function timesOf(samples: number[]): string {
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (share: number) => sorted[Math.ceil(sorted.length * share) - 1].toFixed(1);
  return `${at(0.5)} | ${at(0.95)}`;
}

describe('Benchmark: one edit from a form to the editor', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [...provideQueryBuilderTesting(), provideIcons({ lucideArrowLeftRight })] });
  });

  for (const size of [200, 1000]) {
    it(`shows an edit of a query of ${size} nodes`, async () => {
      const source = new EditorView({ state: EditorState.create({ doc: generateFetchXml(size).text, extensions: [xml()] }) });
      expect(TestBed.inject(XmlParseService).parseXmlManually(source).success).toBe(true);
      source.destroy();

      // As the tree panel of the app does
      const subscription = TestBed.inject(QueryChecksService).warnings$.subscribe();
      const fixture = TestBed.createComponent(CodeEditorComponent);
      fixture.nativeElement.style.cssText = 'display:block;width:800px';
      fixture.detectChanges();

      const nodes = [...TestBed.inject(NodeTreeService).getNodeTree().value];
      const conditions = nodes.filter(node => node.tagName === 'condition' && node.findAttribute('value'));
      const target = conditions[Math.floor(conditions.length / 2)];
      const text$ = TestBed.inject(EditorTextService).text$;
      const write: number[] = [];
      const shown: number[] = [];

      for (let iteration = 0; iteration < WARMUP + SAMPLES; iteration++) {
        await new Promise(resolve => setTimeout(resolve, 50));
        const value = `edit-${iteration}`;
        const arrived = firstValueFrom(text$.pipe(filter(text => text.includes(`value="${value}"`))));
        const start = performance.now();
        target.setAttribute(AttributeData.Condition.Value, value);
        const written = performance.now();
        await arrived;
        if (iteration >= WARMUP) {
          write.push(written - start);
          shown.push(performance.now() - start);
        }
      }

      console.log(`[edit benchmark] ms, ${SAMPLES} edits, ${nodes.length} nodes\n| step | median | p95 |\n|---|---|---|\n`
        + `| the write itself | ${timesOf(write)} |\n| until the editor has the text | ${timesOf(shown)} |`);
      expect(shown.length).toBe(SAMPLES);
      subscription.unsubscribe();
      fixture.destroy();
    }, 120_000);
  }
});
