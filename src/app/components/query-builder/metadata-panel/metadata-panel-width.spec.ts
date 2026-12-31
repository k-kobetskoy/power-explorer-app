import { metadataLayout } from './metadata-panel-width';

describe('metadataLayout', () => {
  it('leaves the whole width to the content while the panel is closed or not measured', () => {
    expect(metadataLayout(1000, false, 320)).toEqual({ covered: false, panelWidth: 320, contentWidth: 1000 });
    expect(metadataLayout(0, true, 320)).toEqual({ covered: false, panelWidth: 320, contentWidth: 0 });
  });

  it('takes the panel and the splitter off the content', () => {
    // A 1440 px window: the content still holds the XML and the code panel
    expect(metadataLayout(1020, true, 320)).toEqual({ covered: false, panelWidth: 320, contentWidth: 692 });
    // A 1280 px window: it does not
    expect(metadataLayout(860, true, 320)).toEqual({ covered: false, panelWidth: 320, contentWidth: 532 });
  });

  it('keeps 280 px for the content and for the panel', () => {
    expect(metadataLayout(700, true, 600)).toEqual({ covered: false, panelWidth: 412, contentWidth: 280 });
    expect(metadataLayout(700, true, 100)).toEqual({ covered: false, panelWidth: 280, contentWidth: 412 });
  });

  it('covers the content below 600 px', () => {
    expect(metadataLayout(600, true, 320).covered).toBe(false);
    expect(metadataLayout(599, true, 320)).toEqual({ covered: true, panelWidth: 599, contentWidth: 599 });
  });
});
