import { TestBed, fakeAsync, flush, flushMicrotasks, tick } from '@angular/core/testing';
import { LiveAnnouncer } from '@angular/cdk/a11y';
import { NodeTreeService } from '../node-tree.service';
import { QueryRenderService } from '../query-render.service';
import { QueryHistoryService, HISTORY_SETTLE_MS } from '../query-history.service';
import { provideQueryBuilderTesting } from '../query-builder-test-providers';
import { QueryNodeData } from '../../models/constants/query-node-data';
import { ShortcutHintsService } from 'src/app/services/shortcut-hints.service';
import { ActivePaneService } from '../active-pane.service';
import { ShortcutDispatcherService } from './shortcut-dispatcher.service';
import { HINT_VISIBLE_MS, ShortcutHint, ShortcutHintService } from './shortcut-hint.service';
import { SettingsLauncherService } from './settings-launcher.service';

describe('ShortcutDispatcherService', () => {
  let dispatcher: ShortcutDispatcherService;
  let tree: NodeTreeService;
  let hint: ShortcutHint | null;
  let builder: HTMLElement;
  let editor: HTMLElement;
  let outside: HTMLElement;
  let announcer: jasmine.SpyObj<LiveAnnouncer>;

  const entity = () => tree.getNodeTree().value.root.next;

  function press(init: KeyboardEventInit & { key: string }): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { cancelable: true, bubbles: true, ...init });
    dispatcher.handle(event);
    return event;
  }

  const ctrl = (key: string, init: KeyboardEventInit = {}) => press({ key, ctrlKey: true, ...init });

  /** The element has to exist in the page: the focus can only go to what is in the document. */
  function pane(name: 'builder' | 'editor' | null): HTMLElement {
    const host = document.createElement('div');
    if (name) host.dataset['pane'] = name;
    const button = document.createElement('button');
    host.appendChild(button);
    document.body.appendChild(host);
    return button;
  }

  beforeEach(() => {
    announcer = jasmine.createSpyObj<LiveAnnouncer>('LiveAnnouncer', ['announce']);
    TestBed.configureTestingModule({
      providers: [...provideQueryBuilderTesting(), { provide: HISTORY_SETTLE_MS, useValue: 0 }, { provide: LiveAnnouncer, useValue: announcer }]
    });
    tree = TestBed.inject(NodeTreeService);
    TestBed.inject(QueryRenderService);
    TestBed.inject(QueryHistoryService);
    dispatcher = TestBed.inject(ShortcutDispatcherService);
    TestBed.inject(ShortcutHintService).hint$.subscribe(value => hint = value);
    hint = null;
    builder = pane('builder');
    editor = pane('editor');
    outside = pane(null);
  });

  afterEach(() => {
    [builder, editor, outside].forEach(element => element.parentElement.remove());
  });

  it('runs a builder shortcut when the focus is in the builder, and takes the key', fakeAsync(() => {
    tree.addNode(QueryNodeData.Attribute.NodeName, entity());
    flushMicrotasks();
    builder.focus();

    const event = ctrl('z');

    expect(event.defaultPrevented).toBeTrue();
    expect(entity().next).toBeNull();
    expect(hint?.text).toBe('Undo');
    flush();
  }));

  it('leaves a builder shortcut alone when the focus is in the editor or nowhere', fakeAsync(() => {
    tree.addNode(QueryNodeData.Attribute.NodeName, entity());
    flushMicrotasks();

    editor.focus();
    expect(ctrl('z').defaultPrevented).toBeFalse();

    outside.focus();
    expect(ctrl('z').defaultPrevented).toBeFalse();

    expect(entity().next).not.toBeNull();
    flush();
  }));

  it('skips an event that something closer to the focus has already taken', fakeAsync(() => {
    tree.addNode(QueryNodeData.Attribute.NodeName, entity());
    flushMicrotasks();
    builder.focus();
    const event = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, cancelable: true });
    event.preventDefault();

    expect(dispatcher.handle(event)).toBeUndefined();
    expect(entity().next).not.toBeNull();
    flush();
  }));

  it('takes Ctrl+Z on a Russian layout by the place of the key', fakeAsync(() => {
    tree.addNode(QueryNodeData.Attribute.NodeName, entity());
    flushMicrotasks();
    builder.focus();

    ctrl('я', { code: 'KeyZ' });

    expect(entity().next).toBeNull();
    flush();
  }));

  it('does not take the keys of Electron', () => {
    builder.focus();

    expect(ctrl('r').defaultPrevented).toBeFalse();
    expect(ctrl('-').defaultPrevented).toBeFalse();
    expect(press({ key: 'F5' }).defaultPrevented).toBeFalse();
  });

  it('shows a muted refusal when there is nothing to undo', () => {
    builder.focus();

    ctrl('z');

    expect(hint?.text).toBe('Nothing to undo');
    expect(hint?.muted).toBeTrue();
    expect(announcer.announce).toHaveBeenCalledWith('Nothing to undo');
  });

  it('redoes with Ctrl+Y and with Ctrl+Shift+Z', fakeAsync(() => {
    const attribute = tree.addNode(QueryNodeData.Attribute.NodeName, entity());
    flushMicrotasks();
    builder.focus();

    ctrl('z');
    ctrl('y');
    expect(entity().next).not.toBeNull();

    ctrl('z');
    ctrl('Z', { shiftKey: true });
    expect(entity().next.id).toBe(attribute.id);
    flush();
  }));

  it('turns the selected node off and on with Ctrl+/', fakeAsync(() => {
    const attribute = tree.addNode(QueryNodeData.Attribute.NodeName, entity());
    tree.selectedNode$ = attribute;
    builder.focus();

    ctrl('/');
    expect(attribute.disabled).toBeTrue();
    expect(hint?.text).toBe('Turn off');

    ctrl('/');
    expect(attribute.disabled).toBeFalsy();
    expect(hint?.text).toBe('Turn on');
    flush();
  }));

  it('does not turn off the entity and says why', () => {
    tree.selectedNode$ = entity();
    builder.focus();

    ctrl('/');

    expect(entity().disabled).toBeFalsy();
    expect(hint?.text).toBe("Can't turn off entity");
    expect(hint?.muted).toBeTrue();
  });

  it('opens Settings from any pane, with no hint', () => {
    const open = jasmine.createSpy('open');
    TestBed.inject(SettingsLauncherService).register(open);

    [builder, editor, outside].forEach(element => {
      element.focus();
      expect(ctrl(',').defaultPrevented).toBeTrue();
    });

    expect(open).toHaveBeenCalledTimes(3);
    expect(hint).toBeNull();
  });

  describe('hint', () => {
    it('counts a repeat of the same shortcut and clears after a moment', fakeAsync(() => {
      builder.focus();

      ctrl('z');
      ctrl('z');
      ctrl('z');
      expect(hint?.count).toBe(3);

      tick(HINT_VISIBLE_MS);
      expect(hint).toBeNull();
    }));

    it('does not count a different shortcut', () => {
      builder.focus();

      ctrl('z');
      ctrl('y');

      expect(hint?.text).toBe('Nothing to redo');
      expect(hint?.count).toBe(1);
    });

    it('shows nothing when the setting is off, but still announces', () => {
      TestBed.inject(ShortcutHintsService).setEnabled(false);
      builder.focus();

      ctrl('z');

      expect(hint).toBeNull();
      expect(announcer.announce).toHaveBeenCalledWith('Nothing to undo');
      TestBed.inject(ShortcutHintsService).setEnabled(true);
    });

    it('belongs to the pane the key was pressed in', () => {
      builder.focus();

      ctrl('z');

      expect(hint?.pane).toBe('builder');
      expect(TestBed.inject(ActivePaneService).pane).toBe('builder');
    });
  });
});
