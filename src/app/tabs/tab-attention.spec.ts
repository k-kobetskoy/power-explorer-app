import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { TabActivity } from './tab-activity';
import { TabAttention, TabMark } from './tab-attention';

const failed: TabMark = { kind: 'failed', reason: 'Query failed' };
const waits: TabMark = { kind: 'waits', reason: 'Sign in required' };

describe('TabAttention', () => {
  let tab: TabActivity;
  let attention: TabAttention;
  let shown: string[];
  let mark: TabMark | null;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [TabActivity, TabAttention] });
    tab = TestBed.inject(TabActivity);
    attention = TestBed.inject(TabAttention);
    shown = [];
    attention.mark$.subscribe(value => mark = value);
  });

  const open = () => {
    tab.setActive(true);
    attention.open();
  };

  it('shows at once in the tab on screen, without a mark', () => {
    attention.hold(failed, () => { shown.push('error'); });

    expect(shown).toEqual(['error']);
    expect(mark).toBeNull();
  });

  it('holds back in a hidden tab and marks it, a failure before a question', () => {
    tab.setActive(false);

    attention.hold(waits, () => { shown.push('question'); });
    expect(mark).toEqual(waits);
    attention.hold(failed, () => { shown.push('error'); });

    expect(shown).toEqual([]);
    expect(mark).toEqual(failed);
  });

  it('shows what waits one by one once the tab is opened', () => {
    const answered = new Subject<void>();
    tab.setActive(false);
    attention.hold(waits, () => {
      shown.push('question');
      return answered;
    });
    attention.hold(failed, () => { shown.push('error'); });

    open();

    expect(shown).toEqual(['question']);
    expect(mark).toBeNull();

    answered.complete();

    expect(shown).toEqual(['question', 'error']);
  });

  it('keeps the rest when the tab is hidden before the first is answered', () => {
    const answered = new Subject<void>();
    tab.setActive(false);
    attention.hold(waits, () => answered);
    attention.hold(failed, () => { shown.push('error'); });
    open();

    tab.setActive(false);
    answered.complete();

    expect(shown).toEqual([]);
    expect(mark).toEqual(failed);

    open();

    expect(shown).toEqual(['error']);
  });

  it('drops what is taken back before the tab is opened', () => {
    tab.setActive(false);
    const drop = attention.hold(waits, () => { shown.push('question'); });

    drop();
    open();

    expect(shown).toEqual([]);
  });

  it('only marks the tab for what has nothing to show', () => {
    tab.setActive(false);
    attention.hold(failed);
    expect(mark).toEqual(failed);

    open();
    tab.setActive(false);

    expect(mark).toBeNull();
  });
});
