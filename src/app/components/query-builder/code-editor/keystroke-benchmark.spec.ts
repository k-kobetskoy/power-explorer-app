/**
 * One letter typed into a field of a form, with the tree, the form and the XML editor on the page. It uses only what
 * the app had before NDM 4.1, so it runs on both sides of that change. Prints the times, asserts that the text arrived.
 */
import { Type } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { xml } from '@codemirror/lang-xml';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { provideIcons } from '@ng-icons/core';
import {
  lucideArrowLeftRight, lucideArrowUpDown, lucideBox, lucideChevronDown, lucideChevronRight, lucideDot, lucideFunnel, lucideLink2, lucideSettings2,
  lucideX
} from '@ng-icons/lucide';
import { provideSpartanHlm } from '@spartan-ng/helm/utils';
import { ControlPanelComponent } from '../control-panel/control-panel.component';
import { EditorTextService } from '../services/editor-text.service';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
import { testQuery } from '../services/query-testing';
import { generateFetchXml } from '../services/xml-parsing-services/generate-fetch-xml';
import { XmlParseService } from '../services/xml-parsing-services/xml-parse.service';
import { TreePanelComponent } from '../tree-panel/tree-panel.component';
import { CodeEditorComponent } from './code-editor.component';

const WARMUP = 5;
const SAMPLES = 40;

function timesOf(samples: number[]): string {
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (share: number) => sorted[Math.ceil(sorted.length * share) - 1].toFixed(1);
  return `${at(0.5)} | ${at(0.95)}`;
}

/** After the microtasks of the current one: what waits for them is part of the key. */
function nextTask(): Promise<void> {
  return new Promise(resolve => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => resolve();
    channel.port2.postMessage(null);
  });
}

describe('Benchmark: one key in a field of a form', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [...provideQueryBuilderTesting(), provideSpartanHlm(), provideIcons({
        lucideArrowLeftRight, lucideArrowUpDown, lucideBox, lucideChevronDown, lucideChevronRight, lucideDot, lucideFunnel, lucideLink2,
        lucideSettings2, lucideX
      })]
    });
  });

  for (const size of [200, 1000]) {
    it(`types into a form of a query of ${size} nodes`, async () => {
      const source = new EditorView({ state: EditorState.create({ doc: generateFetchXml(size).text, extensions: [xml()] }) });
      expect(TestBed.inject(XmlParseService).parseXmlManually(source).success).toBe(true);
      source.destroy();

      const page = document.body.appendChild(document.createElement('div'));
      page.style.cssText = 'width:1200px';
      const fixtures: ComponentFixture<unknown>[] = ([TreePanelComponent, ControlPanelComponent, CodeEditorComponent] as Type<unknown>[])
        .map(component => TestBed.createComponent(component));
      // TestBed takes out the earlier component when it creates the next one
      for (const fixture of fixtures) {
        page.appendChild(fixture.nativeElement);
        fixture.detectChanges();
      }
      const draw = () => {
        fixtures.forEach(fixture => fixture.detectChanges());
        void page.offsetHeight;
      };

      const query = testQuery();
      const attributes = query.nodes().filter(node => node.tagName === 'attribute');
      query.selectedNode = attributes[Math.floor(attributes.length / 2)];
      draw();
      await new Promise(resolve => setTimeout(resolve, 100));
      draw();
      const input = page.querySelector<HTMLInputElement>('#attribute-alias')!;
      input.focus();
      const times: number[] = [];

      for (let iteration = 0; iteration < WARMUP + SAMPLES; iteration++) {
        await new Promise(resolve => setTimeout(resolve, 50));
        input.value = `a${iteration}`;
        const start = performance.now();
        input.dispatchEvent(new InputEvent('input', { bubbles: true }));
        await nextTask();
        draw();
        if (iteration >= WARMUP) times.push(performance.now() - start);
      }

      console.log(`[keystroke benchmark] ms, ${SAMPLES} keys, ${query.nodes().length} nodes\n| median | p95 |\n|---|---|\n| ${timesOf(times)} |`);
      expect(TestBed.inject(EditorTextService).text).toContain(`alias="a${WARMUP + SAMPLES - 1}"`);
      fixtures.forEach(fixture => fixture.destroy());
      page.remove();
    }, 120_000);
  }
});
