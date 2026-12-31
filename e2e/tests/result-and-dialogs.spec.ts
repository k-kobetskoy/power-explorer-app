import { Locator } from '@playwright/test';
import { dismissErrorDialog, field, loadQuery, nodeRow } from '../support/builder';
import { keepingClipboard, setClipboardText } from '../support/clipboard';
import { editorText, withoutWhitespace } from '../support/editor';
import { expect, test } from '../support/fixtures';

const METADATA_WAIT = 60_000;

test.describe('PER-75 the Raw JSON panel in the smallest window', () => {
  test('the raw panel takes at most half of the result area', async ({ app, window }) => {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(960, 740));
    await loadQuery(app, window, '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>');
    await window.getByRole('button', { name: 'Execute' }).click();
    await window.locator('button.view-tab', { hasText: 'Result' }).click();
    await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: 60_000 });

    await window.getByRole('button', { name: 'Raw JSON' }).click();
    const raw = window.locator('.raw-frame');
    await expect(raw).toBeVisible();

    const area = await window.locator('.results-container').boundingBox();
    const panel = await raw.boundingBox();
    expect(panel.width).toBeGreaterThan(50);
    expect(panel.width).toBeLessThanOrEqual(area.width / 2 + 2);
  });
});

test.describe('PER-112 the Request Failed dialog', () => {
  test('the error code does not overlap a message of several lines', async ({ app, window }) => {
    await window.route(/\/api\/data\/v9\.2\/systemusers\?fetchXml=/, route => route.fulfill({
      status: 400,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ error: { code: '0x80040e14', message: 'Generic SQL error.\nThe statement was rejected.\nThird line of the message.' } })
    }));
    await loadQuery(app, window, '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>');
    await window.getByRole('button', { name: 'Execute' }).click();

    const dialog = window.getByRole('dialog');
    await expect(dialog).toContainText('Request Failed', { timeout: 60_000 });
    const message = await dialog.locator('[hlmDialogDescription]').boundingBox();
    const code = await dialog.locator('.error-details').boundingBox();

    expect(code.y).toBeGreaterThanOrEqual(message.y + message.height - 1);
  });
});

test.describe('PER-110 the message in the Value list', () => {
  test('a failed load of the options says so', async ({ app, window }) => {
    const options = /Microsoft\.Dynamics\.CRM\.StateAttributeMetadata\/OptionSet/;
    await window.route(options, route => route.abort('failed'));
    await loadQuery(app, window, '<fetch top="5"><entity name="account"><filter><condition attribute="statecode" operator="eq"/></filter></entity></fetch>');
    await nodeRow(window, 'condition').click();
    await field(window, 'status-value').click({ timeout: METADATA_WAIT });
    await dismissErrorDialog(window);

    await expect(window.getByTestId('option-value-empty')).toContainText('Could not load the options', { timeout: METADATA_WAIT });
  });
});

test.describe('PER-77 the row number column stays at the left edge', () => {
  const wide =
    '<fetch top="5"><entity name="systemuser">' +
    ['fullname', 'domainname', 'internalemailaddress', 'firstname', 'lastname', 'title', 'address1_city', 'address1_country',
      'address1_telephone1', 'jobtitle', 'businessunitid', 'systemuserid', 'createdon', 'modifiedon']
      .map(name => `<attribute name="${name}"/>`).join('') +
    '</entity></fetch>';

  test('the number and the header corner are pinned, opaque, and get an edge only after a scroll', async ({ app, window }) => {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(960, 740));
    await loadQuery(app, window, wide);
    await window.getByRole('button', { name: 'Execute' }).click();
    await window.locator('button.view-tab', { hasText: 'Result' }).click();
    await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: 60_000 });

    const scroller = window.locator('.table-scroll-container');
    const numberCell = window.locator('tr.result-row').first().locator('.row-number-cell');
    const corner = window.locator('th.result-header-cell').first();
    const edge = (cell: Locator) => cell.evaluate(element => getComputedStyle(element).boxShadow);
    const shade = (cell: Locator) => cell.evaluate(element => getComputedStyle(element, '::after').content);

    await expect.poll(() => scroller.evaluate(element => element.scrollWidth - element.clientWidth)).toBeGreaterThan(100);
    expect(await scroller.evaluate(element => element.scrollLeft)).toBe(0);
    expect(await edge(numberCell)).toBe('none');
    const cornerAtRest = await edge(corner);
    expect(await shade(numberCell)).toBe('none');
    expect(await shade(corner)).toBe('none');

    await scroller.evaluate(element => { element.scrollLeft = 400; });
    expect(await scroller.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);

    const frame = await scroller.boundingBox();
    for (const cell of [numberCell, corner]) {
      const box = await cell.boundingBox();
      expect(Math.abs(box.x - frame.x)).toBeLessThanOrEqual(1);
    }
    expect(Math.abs((await corner.boundingBox()).y - frame.y)).toBeLessThanOrEqual(1);

    const alpha = await numberCell.evaluate(element => {
      const context = document.createElement('canvas').getContext('2d');
      context.fillStyle = getComputedStyle(element).backgroundColor;
      context.fillRect(0, 0, 1, 1);
      return context.getImageData(0, 0, 1, 1).data[3];
    });
    expect(alpha).toBe(255);

    const topmost = await numberCell.evaluate(element => {
      const box = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
    });
    expect(topmost).toBe(true);

    await expect.poll(() => edge(numberCell)).not.toBe('none');
    await expect.poll(() => edge(corner)).not.toBe(cornerAtRest);
    await expect.poll(() => shade(numberCell)).not.toBe('none');
    await expect.poll(() => shade(corner)).not.toBe('none');

    await numberCell.click({ position: { x: 2, y: 2 } });
    await expect(numberCell).toHaveClass(/selected/);
    expect((await edge(numberCell)).match(/inset/g).length).toBe(2);
  });
});

test.describe('round trip of a larger query', () => {
  // In the order the tree writes: order first, then attributes (alias before groupby), link-entities, filters
  const nested =
    '<fetch aggregate="true"><entity name="account">' +
    '<order alias="n" descending="1"/>' +
    '<attribute name="name" alias="n" groupby="true"/>' +
    '<attribute name="accountid" alias="c" aggregate="count"/>' +
    '<link-entity name="contact" from="parentcustomerid" to="accountid" link-type="outer" alias="ct">' +
    '<attribute name="statecode" alias="s" groupby="true"/>' +
    '<link-entity name="systemuser" from="systemuserid" to="owninguser" alias="o">' +
    '<filter type="or"><condition attribute="fullname" operator="in"><value>a</value><value>b</value></condition>' +
    '<condition attribute="isdisabled" operator="eq" value="0"/></filter></link-entity></link-entity></entity></fetch>';

  test('aggregate with nested link-entities is parsed and rendered back unchanged', async ({ app, window }) => {
    await loadQuery(app, window, nested);

    await expect(window.locator('.tree-row').filter({ has: window.locator('button[aria-label="Add another link entity"]') })).toHaveCount(2);
    await expect.poll(async () => withoutWhitespace(await editorText(window))).toBe(withoutWhitespace(nested));
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0, { timeout: METADATA_WAIT });
  });
});

test.describe('PER-185 the Raw JSON panel is read-only', () => {
  const RAW = '.raw-frame .cm-content';

  test('typing, pasting and undo change nothing, search opens and Tab leaves the panel', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>');
    await window.getByRole('button', { name: 'Execute' }).click();
    await window.locator('button.view-tab', { hasText: 'Result' }).click();
    await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: 60_000 });
    await window.getByRole('button', { name: 'Raw JSON' }).click();
    await expect(window.locator(RAW)).toContainText('fullname', { timeout: 60_000 });

    const before = await window.locator(RAW).innerText();
    await window.locator(RAW).click();
    await window.keyboard.press('Control+Home');
    await window.keyboard.type('zzz');
    await keepingClipboard(app, async () => {
      await setClipboardText(app, 'pasted');
      await window.keyboard.press('ControlOrMeta+V');
      await window.keyboard.press('ControlOrMeta+Z');
      await window.keyboard.press('Backspace');
      expect(await window.locator(RAW).innerText()).toBe(before);
    });

    await window.keyboard.press('ControlOrMeta+F');
    await expect(window.locator('.raw-frame .cm-search')).toBeVisible();
    await window.keyboard.press('Escape');
    await expect(window.locator('.raw-frame .cm-search')).toHaveCount(0);

    await window.locator(RAW).click();
    await window.keyboard.press('Tab');
    expect(await window.locator(RAW).innerText()).toBe(before);
    await expect(window.locator(RAW)).not.toBeFocused();
  });
});
