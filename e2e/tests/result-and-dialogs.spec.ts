import { dismissErrorDialog, field, loadQuery, nodeRow } from '../support/builder';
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

test.describe('round trip of a larger query', () => {
  // In the order the tree writes: order first, then attributes (alias before groupby), link-entities, filters
  const nested =
    '<fetch aggregate="true"><entity name="account">' +
    '<order attribute="name" descending="1"/>' +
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
