import { holdField } from './list-filter-dialog.service';

describe('holdField (PER-358)', () => {
  let host: HTMLElement;
  let input: HTMLInputElement;
  let other: HTMLInputElement;
  let heard: string[];

  beforeEach(() => {
    heard = [];
    host = document.createElement('div');
    host.innerHTML = '<hlm-autocomplete-search><input></hlm-autocomplete-search><input>';
    document.body.appendChild(host);
    [input, other] = Array.from(host.querySelectorAll('input'));
    ['focusout', 'blur', 'change'].forEach(type => input.addEventListener(type, () => heard.push(type)));
    input.focus();
  });

  afterEach(() => host.remove());

  it('keeps from a field with a list that the focus left it', () => {
    const release = holdField(input);

    other.focus();
    input.dispatchEvent(new Event('change', { bubbles: true }));
    expect(heard).toEqual([]);

    release();
    input.focus();
    other.focus();
    expect(heard).toEqual(['change', 'blur', 'focusout']);
  });

  it('sends no change later when none was held', () => {
    holdField(input)();

    other.focus();

    expect(heard).toEqual(['blur', 'focusout']);
  });

  it('leaves any other focused element alone', () => {
    other.focus();
    heard = [];

    holdField(other)();
    input.focus();
    input.blur();

    expect(heard).toEqual(['blur', 'focusout']);
  });
});
