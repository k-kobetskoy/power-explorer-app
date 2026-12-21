import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { ActivePane, ActivePaneService } from './active-pane.service';

describe('ActivePaneService', () => {
  let service: ActivePaneService;
  let root: HTMLElement;
  let treeButton: HTMLElement;
  let formInput: HTMLElement;
  let editorArea: HTMLElement;
  let toolbarButton: HTMLElement;
  let seen: ActivePane[];

  beforeEach(() => {
    root = document.createElement('div');
    root.innerHTML = `
      <div data-pane="builder"><button id="tree"></button></div>
      <div data-pane="builder" tabindex="-1"><input id="form"></div>
      <div data-pane="editor"><textarea id="editor"></textarea></div>
      <button id="toolbar"></button>`;
    document.body.appendChild(root);
    treeButton = root.querySelector('#tree')!;
    formInput = root.querySelector('#form')!;
    editorArea = root.querySelector('#editor')!;
    toolbarButton = root.querySelector('#toolbar')!;
    service = TestBed.inject(ActivePaneService);
    seen = [];
    service.pane$.subscribe(pane => seen.push(pane));
  });

  afterEach(() => root.remove());

  it('counts the tree and the form under it as one pane', fakeAsync(() => {
    treeButton.focus();
    formInput.focus();
    tick();

    expect(seen).toEqual([null, 'builder']);
  }));

  it('follows the focus to the editor and back', fakeAsync(() => {
    treeButton.focus();
    editorArea.focus();
    expect(service.pane).toBe('editor');

    treeButton.focus();
    expect(service.pane).toBe('builder');
    tick();
  }));

  it('has no pane when the focus is on something else, or nowhere', fakeAsync(() => {
    treeButton.focus();
    toolbarButton.focus();
    expect(service.pane).toBeNull();

    treeButton.focus();
    treeButton.blur();
    tick();
    expect(service.pane).toBeNull();
  }));

  it('stops following the focus once it is destroyed', fakeAsync(() => {
    treeButton.focus();
    TestBed.resetTestingModule();

    editorArea.focus();
    tick();

    expect(service.pane).toBe('builder');
  }));
});
