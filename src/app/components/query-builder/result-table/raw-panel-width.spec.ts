import { rawPanelInitialWidth } from './raw-panel-width';

describe('rawPanelInitialWidth', () => {
  it('falls back to 300 when the split has no width', () => {
    expect(rawPanelInitialWidth(0)).toBe(300);
    expect(rawPanelInitialWidth(NaN)).toBe(300);
  });

  it('takes half of a narrow split', () => {
    expect(rawPanelInitialWidth(400)).toBe(200);
    expect(rawPanelInitialWidth(301)).toBe(150);
  });

  it('is 300 in a wide split', () => {
    expect(rawPanelInitialWidth(600)).toBe(300);
    expect(rawPanelInitialWidth(1400)).toBe(300);
  });
});
