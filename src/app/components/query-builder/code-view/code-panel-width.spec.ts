import { CODE_MIN_WIDTH, GUTTER_WIDTH, XML_MIN_WIDTH, codePanelShare, codePanelWidth } from './code-panel-width';

describe('the width of the code panel', () => {
  it('takes its share of the room beside the splitter', () => {
    expect(codePanelWidth(1008, 0.5)).toBe(500);
    expect(codePanelWidth(1008, 0.6)).toBe(600);
  });

  it('keeps both parts at their minimum', () => {
    expect(codePanelWidth(1008, 0.1)).toBe(CODE_MIN_WIDTH);
    expect(codePanelWidth(1008, 0.9)).toBe(1008 - GUTTER_WIDTH - XML_MIN_WIDTH);
  });

  it('gives the share back for a width', () => {
    expect(codePanelShare(1008, codePanelWidth(1008, 0.4))).toBeCloseTo(0.4);
  });
});
