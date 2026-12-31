import { Page } from '@playwright/test';
import { loadQuery, nodeRow, treeRow } from '../support/builder';
import { expect, test } from '../support/fixtures';

const query =
  '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/>' +
  '<link-entity name="businessunit" from="businessunitid" to="businessunitid" alias="bu"><attribute name="name"/></link-entity>' +
  '<filter><condition attribute="fullname" operator="not-null"/></filter>' +
  '</entity></fetch>';

const filledLines = (window: Page) => window.locator('.cm-line.pe-node-tag-line');
const stripes = (window: Page) => window.locator('.pe-node-stripe');
const editorScroll = (window: Page) => window.locator('.cm-scroller');

const scrollTop = (window: Page) => editorScroll(window).evaluate(scroller => scroller.scrollTop);

test.describe('PER-178 the editor marks the lines of the selected node', () => {
  test('a condition fills its line, a link-entity with children fills its two tags and marks the block', async ({ app, window }) => {
    await loadQuery(app, window, query);

    await nodeRow(window, 'condition').click();
    await expect(filledLines(window)).toHaveCount(1);
    await expect(filledLines(window)).toContainText('<condition attribute="fullname"');
    await expect(stripes(window)).toHaveCount(1);

    await nodeRow(window, 'link entity').click();
    await expect(filledLines(window)).toHaveCount(2);
    await expect(filledLines(window).first()).toContainText('<link-entity name="businessunit"');
    await expect(filledLines(window).last()).toContainText('</link-entity>');
    // The opening tag, the attribute inside and the closing tag
    await expect(stripes(window)).toHaveCount(3);
  });

  test('a character typed in the editor takes the marks away, deleting it brings them back', async ({ app, window }) => {
    await loadQuery(app, window, query);
    await nodeRow(window, 'condition').click();
    await expect(filledLines(window)).toHaveCount(1);

    await window.locator('.cm-content').click();
    await window.keyboard.press('ControlOrMeta+End');
    await window.keyboard.type(' ');
    await expect(window.locator('[data-testid="unparsed-edits-mark"]')).toHaveText('Unparsed edits');
    await expect(filledLines(window)).toHaveCount(0);
    await expect(stripes(window)).toHaveCount(0);

    await window.keyboard.press('Backspace');
    await expect(window.locator('[data-testid="unparsed-edits-mark"]')).toHaveText('');
    await expect(filledLines(window)).toHaveCount(1);
    await expect(stripes(window)).toHaveCount(1);
  });

  test('a node out of sight is scrolled to once, and Parse does not scroll', async ({ app, window }) => {
    const attributes = Array.from({ length: 150 }, (_, index) => `<attribute name="column${index}"/>`).join('');
    await loadQuery(app, window, `<fetch top="3"><entity name="systemuser">${attributes}</entity></fetch>`);
    await expect(treeRow(window, 'column149')).toBeVisible();
    expect(await scrollTop(window)).toBe(0);

    await treeRow(window, 'column140').first().click();
    await expect(filledLines(window)).toContainText('column140');
    await expect(filledLines(window)).toBeInViewport({ ratio: 1 });
    expect(await scrollTop(window)).toBeGreaterThan(0);

    await editorScroll(window).evaluate(scroller => { scroller.scrollTop = 0; });
    await window.getByRole('button', { name: 'Parse' }).click();
    await expect(treeRow(window, 'column140').first()).toHaveClass(/selected/);
    // A scroll would come within a frame or two of the new selection
    await window.waitForTimeout(500);
    expect(await scrollTop(window)).toBe(0);

    // The line is only in the document of the editor while it is near the screen
    await editorScroll(window).evaluate(scroller => { scroller.scrollTop = scroller.scrollHeight; });
    await expect(filledLines(window)).toContainText('column140');
  });
});
