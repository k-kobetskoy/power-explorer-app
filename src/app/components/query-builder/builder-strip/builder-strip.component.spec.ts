import { TestBed } from '@angular/core/testing';
import { provideQueryBuilderTesting } from '../services/query-builder-test-providers';
import { SHORTCUT_KEYS_STORAGE_KEY, ShortcutKeysService } from '../services/shortcuts/shortcut-keys.service';
import { BuilderStripComponent } from './builder-strip.component';

describe('BuilderStripComponent (PER-126)', () => {
  beforeEach(() => localStorage.removeItem(SHORTCUT_KEYS_STORAGE_KEY));
  afterEach(() => localStorage.removeItem(SHORTCUT_KEYS_STORAGE_KEY));

  function create() {
    TestBed.configureTestingModule({ imports: [BuilderStripComponent], providers: provideQueryBuilderTesting() });
    const component = TestBed.createComponent(BuilderStripComponent).componentInstance;
    const tips = { undo: [] as string[], redo: [] as string[] };
    component.undoTooltip$.subscribe(text => tips.undo.push(text));
    component.redoTooltip$.subscribe(text => tips.redo.push(text));
    return { tips, keys: TestBed.inject(ShortcutKeysService) };
  }

  it('names the first key of Undo and Redo in the tooltips', () => {
    const { tips } = create();

    expect(tips.undo).toEqual([expect.stringMatching(/^Undo \((Ctrl|Cmd)\+Z\)$/)]);
    expect(tips.redo).toEqual([expect.stringMatching(/^Redo \((Ctrl|Cmd)\+Y\)$/)]);
  });

  it('follows the keys of Settings at once, and shows only the name for a command with no key', () => {
    const { tips, keys } = create();

    keys.assign('undo', 0, 'Mod+J');
    keys.remove('redo', 'Mod+Y');
    keys.remove('redo', 'Mod+Shift+Z');

    expect(tips.undo.at(-1)).toMatch(/^Undo \((Ctrl|Cmd)\+J\)$/);
    expect(tips.redo.at(-1)).toBe('Redo');
  });
});
