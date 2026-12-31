import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ListFilterView } from '../models/list-filter';
import { ListFilterService } from '../services/list-filter.service';
import { ListFilterFooterComponent } from './list-filter-footer.component';

describe('ListFilterFooterComponent (PER-358)', () => {
  let fixture: ComponentFixture<ListFilterFooterComponent>;
  const on: ListFilterView = { status: 'on', name: 'Contoso Core', shortName: 'Contoso Core', hidden: 1025, search: '', empty: false };

  const show = (view: ListFilterView) => {
    fixture.componentRef.setInput('view', view);
    fixture.detectChanges();
    return Array.from<HTMLButtonElement>(fixture.nativeElement.querySelectorAll('button'));
  };

  beforeEach(() => fixture = TestBed.createComponent(ListFilterFooterComponent));

  // A list that opens moves the focus to the first tab stop in it
  it('has no tab stop', () => {
    const buttons = show(on);

    expect(buttons.map(button => button.getAttribute('tabindex'))).toEqual(['-1', '-1']);
  });

  it('says what is hidden and turns the filter off', () => {
    const turnOff = vi.spyOn(fixture.debugElement.injector.get(ListFilterService), 'turnOff').mockImplementation(() => undefined);

    const [open, action] = show(on);
    action.click();

    expect(open.title).toBe('Contoso Core · 1,025 hidden');
    expect(action.textContent!.trim()).toBe('Turn off');
    expect(turnOff).toHaveBeenCalled();
  });

  describe('with a long name', () => {
    const name = 'Fabrikam Strategic Partnership Programme Extensions';
    const long: ListFilterView = { ...on, name, shortName: name, hidden: 14 };

    /** Whether the text is on screen from end to end: nothing around it cuts it off. */
    const isWhole = (text: string) => {
      const button: HTMLElement = fixture.nativeElement.querySelector('button');
      const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const start = node.textContent!.indexOf(text);
        if (start < 0) continue;
        const range = document.createRange();
        range.setStart(node, start);
        range.setEnd(node, start + text.length);
        const box = range.getBoundingClientRect();
        // The text for the other width of the list is not shown
        if (!box.width) continue;

        const around: Element[] = [button];
        for (let element = node.parentElement!; element !== button; element = element.parentElement!) {
          if (getComputedStyle(element).overflow !== 'visible') around.push(element);
        }
        return around.every(element => box.right <= element.getBoundingClientRect().right + 0.5);
      }
      return false;
    };

    const showIn = (width: number, view: ListFilterView) => {
      fixture.nativeElement.style.width = `${width}px`;
      show(view);
    };

    it.each<[ListFilterView['status'], string[]]>([
      ['on', [' · 14 hidden']],
      ['off', [' is off']],
      ['loading', ['Loading ', '. Showing all']],
      ['failed', [' not applied: could not load']],
      ['missing', [' not found. Showing all']],
      ['sign-in', ['Sign in to apply ']]
    ])('keeps what it says about the name whole: %s', (status, texts) => {
      showIn(360, { ...long, status });

      for (const text of texts) expect(isWhole(text), text).toBe(true);
      expect(isWhole(name), 'the name is what gets cut').toBe(false);
    });

    it.each<[ListFilterView['status'], string]>([
      ['on', '14 hidden'],
      ['off', 'Off'],
      ['loading', 'Loading…'],
      ['failed', 'Failed'],
      ['missing', 'Not found'],
      ['sign-in', 'Sign in']
    ])('says it in full in a narrow list: %s', (status, text) => {
      showIn(178, { ...long, status });

      expect(isWhole(text)).toBe(true);
    });
  });
});
