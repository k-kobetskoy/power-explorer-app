describe('autocomplete panel without options', () => {
  let panel: HTMLElement;

  beforeEach(() => {
    panel = document.createElement('hlm-autocomplete-content');
    document.body.appendChild(panel);
  });

  afterEach(() => panel.remove());

  it('is not shown while brain marks it empty', () => {
    panel.setAttribute('data-empty', '');

    expect(getComputedStyle(panel).display).toBe('none');
  });

  it('is shown again when options arrive', () => {
    panel.setAttribute('data-empty', '');
    panel.removeAttribute('data-empty');

    expect(getComputedStyle(panel).display).not.toBe('none');
  });
});
