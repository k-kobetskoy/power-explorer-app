import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { of } from 'rxjs';
import { AttributeData, getAttributeData } from '../../../models/constants/attribute-data';
import { QueryNodeData } from '../../../models/constants/query-node-data';
import { labelOf } from '../../../core/node-label';
import { BuilderUiEventsService } from '../../../services/builder-ui-events.service';
import { EntityEntityService } from '../../../services/entity-services/entity-entity.service';
import { provideQueryBuilderTesting } from '../../../services/query-builder-test-providers';
import { queryText } from '../../../services/query-model-testing';
import { QueryStore } from '../../../store/query-store';
import { ControlPanelComponent } from '../../control-panel.component';
import { FilterFormComponent } from './filter-form.component';
import { TestNode, TestQuery, testQuery } from '../../../services/query-testing';

describe('Filter form', () => {
  let fixture: ComponentFixture<ControlPanelComponent>;
  let nodeTree: TestQuery;
  let entity: TestNode;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ControlPanelComponent],
      providers: [...provideQueryBuilderTesting()]
    });
    vi.spyOn(TestBed.inject(EntityEntityService), 'getEntities').mockReturnValue(of([
      { logicalName: 'account', displayName: 'Account', entitySetName: 'accounts' },
    ]));
    nodeTree = testQuery();
    entity = nodeTree.root.next!;
    entity.setAttribute(AttributeData.Entity.Name, 'account');
    fixture = TestBed.createComponent(ControlPanelComponent);
  });

  function settle(): void {
    fixture.detectChanges();
    tick(100);
    fixture.detectChanges();
  }

  function open(filter: TestNode): FilterFormComponent {
    nodeTree.selectedNode = filter;
    settle();
    return fixture.debugElement.query(By.directive(FilterFormComponent)).componentInstance;
  }

  function finish(): void {
    fixture.destroy();
    flush();
    discardPeriodicTasks();
  }

  const newFilter = (attributes: { [name: string]: string } = {}): TestNode => {
    const filter = nodeTree.addNode(QueryNodeData.Filter.NodeName, entity);
    Object.entries(attributes).forEach(([name, text]) => filter.setAttribute(getAttributeData('filter', name), text));
    return filter;
  };
  const value = (node: TestNode, name: string) => node.value(name);
  const label = (node: TestNode): string => labelOf(node.model).text;
  const xml = () => queryText();

  describe('type', () => {
    it('shows And and "and" in the tree for a filter without type, and writes nothing', fakeAsync(() => {
      const filter = newFilter();
      const form = open(filter);

      expect(form.filterTypeFormControl.value).toBe('and');
      expect(filter.value('type')).toBeUndefined();
      expect(xml()).not.toContain('type=');
      expect(label(filter)).toBe('and');
      finish();
    }));

    it('treats an empty type as "and" and leaves it as it is', fakeAsync(() => {
      const filter = newFilter({ type: '' });
      const form = open(filter);

      expect(form.filterTypeFormControl.value).toBe('and');
      expect(value(filter, 'type')).toBe('');
      expect(label(filter)).toBe('and');
      finish();
    }));

    it('keeps an explicit "and" and shows it', fakeAsync(() => {
      const filter = newFilter({ type: 'and' });
      const form = open(filter);

      expect(form.filterTypeFormControl.value).toBe('and');
      expect(xml()).toContain('<filter type="and"');
      expect(label(filter)).toBe('and');
      finish();
    }));

    it('writes "or" when chosen and "and" when the choice is taken back', fakeAsync(() => {
      const filter = newFilter();
      const form = open(filter);

      form.filterTypeFormControl.setValue('or');
      tick(100);
      expect(value(filter, 'type')).toBe('or');
      expect(label(filter)).toBe('or');

      form.filterTypeFormControl.setValue('and');
      tick(100);
      expect(value(filter, 'type')).toBe('and');
      expect(label(filter)).toBe('and');
      finish();
    }));

    it('shows a value that is not a filter type as it is', fakeAsync(() => {
      const filter = newFilter({ type: 'xor' });
      const form = open(filter);

      expect(form.filterTypeFormControl.value).toBe('xor');
      expect(label(filter)).toBe('xor');
      finish();
    }));

    it('follows the node back to "and" when the attribute is removed', fakeAsync(() => {
      const filter = newFilter({ type: 'or' });
      const form = open(filter);
      expect(form.filterTypeFormControl.value).toBe('or');

      filter.removeAttribute('type');
      settle();

      expect(form.filterTypeFormControl.value).toBe('and');
      expect(label(filter)).toBe('and');
      finish();
    }));
  });

  describe('quick find flags', () => {
    const flags = (form: FilterFormComponent) => ({
      quickFind: form.isQuickFindFieldsFormControl,
      apply: form.overrideQuickFindRecordLimitEnabledFormControl,
      bypass: form.overrideQuickFindRecordLimitDisabledFormControl
    });
    const quickFind = 'isquickfindfields';
    const apply = 'overridequickfindrecordlimitenabled';
    const bypass = 'overridequickfindrecordlimitdisabled';

    it('makes both overrides unavailable while Is quick find is off, without touching the XML', fakeAsync(() => {
      const filter = newFilter();
      const { apply: applyControl, bypass: bypassControl } = flags(open(filter));

      expect(applyControl.disabled).toBe(true);
      expect(bypassControl.disabled).toBe(true);
      expect(filter.attributes).toEqual([]);
      finish();
    }));

    it('makes both overrides available when Is quick find is on', fakeAsync(() => {
      const form = open(newFilter({ [quickFind]: 'true' }));

      expect(flags(form).apply.enabled).toBe(true);
      expect(flags(form).bypass.enabled).toBe(true);
      finish();
    }));

    it('unlocks the overrides when the user turns Is quick find on', fakeAsync(() => {
      const filter = newFilter();
      const form = open(filter);

      flags(form).quickFind.setValue(true);
      settle();

      expect(value(filter, quickFind)).toBe('true');
      expect(flags(form).apply.enabled).toBe(true);
      expect(flags(form).bypass.enabled).toBe(true);
      finish();
    }));

    it('clears the other override when one is turned on', fakeAsync(() => {
      const filter = newFilter({ [quickFind]: 'true' });
      const form = open(filter);

      flags(form).apply.setValue(true);
      settle();
      expect(value(filter, apply)).toBe('true');
      expect(filter.value(bypass)).toBeUndefined();

      flags(form).bypass.setValue(true);
      settle();
      expect(value(filter, bypass)).toBe('true');
      expect(value(filter, apply)).toBe('false');
      expect(flags(form).apply.value).toBe(false);

      flags(form).apply.setValue(true);
      settle();
      expect(value(filter, apply)).toBe('true');
      expect(value(filter, bypass)).toBe('false');
      expect(xml()).toContain(`${apply}="true"`);
      expect(xml()).not.toContain(bypass);
      finish();
    }));

    it('takes one Undo step for a click that changes two flags (PER-248)', fakeAsync(() => {
      const filter = newFilter({ [quickFind]: 'true', [apply]: 'true' });
      const form = open(filter);

      flags(form).bypass.setValue(true);
      settle();
      TestBed.inject(QueryStore).undo();
      settle();

      const restored = nodeTree.nodes().find(node => node.id === filter.id)!;
      expect(value(restored, apply)).toBe('true');
      expect(restored.value(bypass)).toBeUndefined();
      finish();
    }));

    const checkbox = (id: string): HTMLElement => fixture.nativeElement.querySelector(`#${id}-checkbox`);

    it.each([
      ['override-quick-find-record-limit-enabled'],
      ['override-quick-find-record-limit-disabled']
    ])('gives Is quick find the focus that Undo and Redo ask for on the disabled checkbox %s', fakeAsync((id: string) => {
      open(newFilter());

      TestBed.inject(BuilderUiEventsService).requestFormFocus({ id: `${id}-checkbox` });
      settle();

      expect(document.activeElement).toBe(checkbox('is-quick-find-fields'));
      finish();
    }));

    it.each([
      ['override-quick-find-record-limit-enabled', apply],
      ['override-quick-find-record-limit-disabled', bypass]
    ])('keeps the focus in the form when the user clears the checkbox %s that only the XML made available',
      fakeAsync((id: string, attribute: string) => {
        open(newFilter({ [attribute]: 'true' }));

        checkbox(id).focus();
        expect(document.activeElement).toBe(checkbox(id));
        checkbox(id).click();
        settle();

        expect(document.activeElement).toBe(checkbox('is-quick-find-fields'));
        finish();
      }));

    it('clears both overrides and locks them when the user turns Is quick find off', fakeAsync(() => {
      const filter = newFilter({ [quickFind]: 'true', [apply]: 'true' });
      const form = open(filter);

      flags(form).quickFind.setValue(false);
      settle();

      expect(value(filter, apply)).toBe('false');
      expect(filter.value(bypass)).toBeUndefined();
      expect(flags(form).apply.value).toBe(false);
      expect(flags(form).apply.disabled).toBe(true);
      expect(flags(form).bypass.disabled).toBe(true);
      expect(xml()).not.toContain('overridequickfind');
      finish();
    }));

    it('keeps an override from the XML checked and available without quick find, and locks it once cleared', fakeAsync(() => {
      const filter = newFilter({ [bypass]: 'true' });
      const form = open(filter);

      expect(flags(form).bypass.value).toBe(true);
      expect(flags(form).bypass.enabled).toBe(true);
      expect(flags(form).apply.disabled).toBe(true);
      expect(value(filter, bypass)).toBe('true');

      flags(form).bypass.setValue(false);
      settle();

      expect(value(filter, bypass)).toBe('false');
      expect(flags(form).bypass.disabled).toBe(true);
      finish();
    }));

    it('shows both overrides from the XML as checked, and either can be cleared', fakeAsync(() => {
      const filter = newFilter({ [apply]: 'true', [bypass]: 'true' });
      const form = open(filter);

      expect(flags(form).apply.value).toBe(true);
      expect(flags(form).bypass.value).toBe(true);
      expect(flags(form).apply.enabled).toBe(true);
      expect(flags(form).bypass.enabled).toBe(true);
      expect(value(filter, apply)).toBe('true');
      expect(value(filter, bypass)).toBe('true');

      flags(form).apply.setValue(false);
      settle();
      expect(value(filter, apply)).toBe('false');
      expect(value(filter, bypass)).toBe('true');
      expect(flags(form).bypass.enabled).toBe(true);
      finish();
    }));

    it('reads 1 as true and leaves a value that is not a boolean available', fakeAsync(() => {
      const form = open(newFilter({ [quickFind]: '1', [apply]: 'yes' }));

      expect(flags(form).quickFind.value).toBe(true);
      expect(flags(form).apply.value).toBe(false);
      expect(flags(form).apply.enabled).toBe(true);
      finish();
    }));

    [apply, bypass].forEach(name => {
      it(`keeps ${name}="yes" available without Is quick find, and locks it once the user has switched it on and off`, fakeAsync(() => {
        const filter = newFilter({ [name]: 'yes' });
        const form = open(filter);
        const control = name === apply ? flags(form).apply : flags(form).bypass;

        expect(control.value).toBe(false);
        expect(control.enabled).toBe(true);
        expect(value(filter, name)).toBe('yes');
        expect(xml()).toContain(`${name}="yes"`);

        control.setValue(true);
        settle();
        expect(value(filter, name)).toBe('true');
        expect(control.enabled).toBe(true);

        control.setValue(false);
        settle();
        expect(value(filter, name)).toBe('false');
        expect(control.disabled).toBe(true);
        finish();
      }));
    });

    it('locks an override whose value is false, 0 or empty when Is quick find is off', fakeAsync(() => {
      const form = open(newFilter({ [apply]: '0', [bypass]: 'false' }));

      expect(flags(form).apply.disabled).toBe(true);
      expect(flags(form).bypass.disabled).toBe(true);
      finish();
    }));

    it('does not mark a locked override label as enabled in the view', fakeAsync(() => {
      open(newFilter());
      const labels: HTMLElement[] = Array.from(fixture.nativeElement.querySelectorAll('label[for^="override-quick-find"]'));

      expect(labels.length).toBe(2);
      labels.forEach(element => expect(element.classList).toContain('opacity-50'));
      finish();
    }));
  });

  describe('hint', () => {
    const note = () => fixture.nativeElement.querySelector('#filter-hint-note');
    const trigger =() => fixture.nativeElement.querySelector('#filter-hint');

    it('is enabled under And while empty, with a note that describes it', fakeAsync(() => {
      const form = open(newFilter());

      expect(form.hintFormControl.enabled).toBe(true);
      expect(note().textContent.trim()).toBe('Works only with the filter type Or.');
      expect(trigger().getAttribute('aria-describedby')).toContain('filter-hint-note');
      finish();
    }));

    it('opens under Or, writes union and removes the attribute on "--"', fakeAsync(() => {
      const filter = newFilter();
      const form = open(filter);

      form.filterTypeFormControl.setValue('or');
      settle();
      expect(note()).toBeNull();
      expect(trigger().getAttribute('aria-describedby') ?? '').not.toContain('filter-hint-note');

      form.hintFormControl.setValue('union');
      tick(100);
      expect(xml()).toContain('hint="union"');

      form.hintFormControl.setValue('');
      tick(100);
      expect(xml()).not.toContain('hint');
      finish();
    }));

    it('keeps union when Or changes to And, so the user can remove it', fakeAsync(() => {
      const filter = newFilter({ type: 'or', hint: 'union' });
      const form = open(filter);

      form.filterTypeFormControl.setValue('and');
      settle();

      expect(value(filter, 'hint')).toBe('union');
      expect(form.hintFormControl.enabled).toBe(true);
      finish();
    }));

    it('shows the note as soon as the hint is removed under And', fakeAsync(() => {
      const form = open(newFilter({ hint: 'union' }));
      expect(note()).toBeNull();

      form.hintFormControl.setValue('');
      settle();

      expect(xml()).not.toContain('hint');
      expect(form.hintFormControl.enabled).toBe(true);
      expect(note()).not.toBeNull();
      finish();
    }));

    it('shows an unknown value and keeps it in the XML', fakeAsync(() => {
      const filter = newFilter({ hint: 'fastscan' });
      const form = open(filter);

      expect(form.hintFormControl.enabled).toBe(true);
      expect(form.hintFormControl.value).toBe('fastscan');
      expect(form.hintOptions.map(option => option.value)).toEqual(['', 'union', 'fastscan']);
      expect(value(filter, 'hint')).toBe('fastscan');

      form.hintFormControl.setValue('');
      settle();
      expect(form.hintOptions.map(option => option.value)).toEqual(['', 'union']);
      finish();
    }));
  });
});
