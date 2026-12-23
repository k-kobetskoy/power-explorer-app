import { ElectronApplication, Page } from '@playwright/test';
import { chooseOption, field, loadQuery, nodeRow, treeRow } from '../support/builder';
import { expect, test } from '../support/fixtures';
import { STEP_WAIT, expectSameFocusedElement, expectXml, stepUntil, watchView } from '../support/form-state';

const query = '<fetch top="3"><entity name="account"><attribute name="name"/>' +
  '<filter><condition attribute="name" operator="eq" value="x"/></filter></entity></fetch>';

const filterType = (window: Page) => field(window, 'filter-type');
const quickFind = (window: Page) => window.locator('#is-quick-find-fields-checkbox');

async function openFilter(app: ElectronApplication, window: Page): Promise<void> {
  await loadQuery(app, window, query);
  await nodeRow(window, 'filter').click();
  await expect(filterType(window)).toContainText('And');
}

test.describe('PER-240 the filter form keeps its focus across the change of the model', () => {
  test('a switch of the type or of a checkbox keeps the focus and the element', async ({ app, window }) => {
    await openFilter(app, window);

    const type = await filterType(window).elementHandle();
    await chooseOption(window, 'filter-type', 'Or');
    await expectXml(window, '<filter type="or">');
    await expectSameFocusedElement(type);

    const checkbox = await quickFind(window).elementHandle();
    await quickFind(window).click();
    await expectXml(window, 'isquickfindfields="true"');
    await expect(quickFind(window)).toHaveAttribute('aria-checked', 'true');
    await expectSameFocusedElement(checkbox);
  });

  test('Undo and Redo update the open form', async ({ app, window }) => {
    await openFilter(app, window);
    const typeShows = (label: string) => () => expect(filterType(window)).toContainText(label, STEP_WAIT);
    const quickFindShows = (checked: boolean) => () => expect(quickFind(window)).toHaveAttribute('aria-checked', String(checked), STEP_WAIT);

    await chooseOption(window, 'filter-type', 'Or');
    await expectXml(window, '<filter type="or">');
    await stepUntil(window, 'undo', typeShows('And'));
    await stepUntil(window, 'redo', typeShows('Or'));

    await quickFind(window).click();
    await expectXml(window, 'isquickfindfields="true"');
    await stepUntil(window, 'undo', quickFindShows(false));
    await stepUntil(window, 'redo', quickFindShows(true));
  });

  test('an edit and Undo keep the collapsed filter and the marked node', async ({ app, window }) => {
    await openFilter(app, window);
    const filter = nodeRow(window, 'filter');
    await filter.locator('.expand-icon').click();
    const expectView = await watchView(window, filter, treeRow(window, /name.*x/));

    await chooseOption(window, 'filter-type', 'Or');
    await expectView('<filter type="or">');

    await stepUntil(window, 'undo', async () => {
      await expect(filterType(window)).toContainText('And', STEP_WAIT);
      await expectView('<filter>', STEP_WAIT);
    });
  });
});
