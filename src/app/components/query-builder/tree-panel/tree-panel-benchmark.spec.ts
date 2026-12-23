/**
 * What one letter typed into a node costs on large queries, with the tree panel drawn again. Prints the times
 * (`--reporters verbose` shows them) and asserts only that the panel was drawn: a time limit would fail on a slow machine.
 */
import { TestBed, discardPeriodicTasks, fakeAsync, flush, flushMicrotasks, tick } from '@angular/core/testing';
import { xml } from '@codemirror/lang-xml';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { provideIcons } from '@ng-icons/core';
import { lucideArrowUpDown, lucideBox, lucideChevronDown, lucideDot, lucideFunnel, lucideLink2, lucideSettings2 } from '@ng-icons/lucide';
import { provideSpartanHlm } from '@spartan-ng/helm/utils';
import { IAttributeData } from '../models/constants/attribute-data';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
import { generateFetchXml } from '../services/xml-parsing-services/generate-fetch-xml';
import { XmlParseService } from '../services/xml-parsing-services/xml-parse.service';
import { VERIFY_PATCH } from '../store/old-tree-patcher';
import { TreePanelComponent } from './tree-panel.component';
import { testQuery } from '../services/query-testing';

const WARMUP = 3;
const SAMPLES = 15;

describe('Tree panel benchmark', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [TreePanelComponent],
      providers: [provideQueryBuilderTesting(), provideSpartanHlm(), { provide: VERIFY_PATCH, useValue: false },
        provideIcons({ lucideArrowUpDown, lucideBox, lucideChevronDown, lucideDot, lucideFunnel, lucideLink2, lucideSettings2 })]
    });
  });

  for (const size of [200, 1000]) {
    it(`draws a query of ${size} nodes again after one letter`, fakeAsync(() => {
      const nodeTree = testQuery();
      const { text } = generateFetchXml(size);
      const view = new EditorView({ state: EditorState.create({ doc: text, extensions: [xml()] }) });
      expect(TestBed.inject(XmlParseService).parseXmlManually(view).errors).toEqual([]);
      view.destroy();
      const fixture = TestBed.createComponent(TreePanelComponent);
      const draw = () => {
        flushMicrotasks();
        fixture.detectChanges();
      };
      draw();
      tick(100);
      draw();

      const nodes = nodeTree.nodes();
      const target = nodes.filter(node => node.tagName === 'attribute').at(-1)!;
      nodeTree.selectedNode = target;
      draw();

      const times: number[] = [];
      for (let index = 0; index < WARMUP + SAMPLES; index++) {
        const start = performance.now();
        target.setAttribute({ EditorName: 'alias' } as IAttributeData, `letter${index}`);
        draw();
        const time = performance.now() - start;
        if (index >= WARMUP) times.push(time);
        tick(100);
        draw();
      }

      times.sort((a, b) => a - b);
      const at = (share: number) => times[Math.ceil(times.length * share) - 1].toFixed(2);
      console.log(`[tree panel benchmark] ms\n| nodes | median | p95 | samples |\n|---|---|---|---|\n| ${nodes.length} | ${at(0.5)} | ${at(0.95)} | ${SAMPLES} |`);

      expect(fixture.nativeElement.querySelector('.tree-row.selected').textContent).toContain(`letter${WARMUP + SAMPLES - 1}`);

      fixture.destroy();
      flush();
      discardPeriodicTasks();
    }), 120_000);
  }
});
