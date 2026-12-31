import { ElectronApplication, Page, Route } from '@playwright/test';
import * as fs from 'fs';
import { dismissErrorDialog, openSettings } from '../support/builder';
import { clipboardText, keepingClipboard } from '../support/clipboard';
import { expect, launchApp, test } from '../support/fixtures';
import { parse, replaceEditorText } from '../support/editor';
import { columnList } from '../support/requests';
import { expectEnvironment, tabs } from '../support/tabs';

/** Every character a string of one of the formats could change. */
const AWKWARD = 'a&quot;b\'c`d\\e${f}g%PATH%h$i!j&lt;k&amp;l \u2018\u201c Привіт';
const USERS = '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/><filter>'
  + `<condition attribute="fullname" operator="ne" value="${AWKWARD}"/>`
  + '<condition attribute="isdisabled" operator="eq" value="0"/></filter></entity></fetch>';
const MORE_USERS = '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/><attribute name="createdon"/></entity></fetch>';
const DISTINCT_COUNT = '<fetch aggregate="true"><entity name="systemuser">'
  + '<attribute name="systemuserid" aggregate="countcolumn" distinct="true" alias="n"/></entity></fetch>';
const UNKNOWN_COLUMN = '<fetch><entity name="systemuser"><attribute name="fullname"/><filter>'
  + '<condition attribute="nosuchcolumn" operator="eq" value="1"/></filter></entity></fetch>';
/** The first metadata of a table takes a while */
const METADATA_WAIT = 90_000;
const UNPARSED = 'The XML editor has unparsed edits. Parse them to see the code.';

const panel = (window: Page) => window.getByRole('region', { name: 'Code' });
const code = (window: Page) => panel(window).locator('.cm-content');
const toggle = (window: Page) => window.getByTestId('code-toggle');
const format = (window: Page) => panel(window).getByRole('combobox', { name: 'Code format' });
const editorFrame = (window: Page) => window.locator('[data-pane="editor"]');
const editor = (window: Page) => editorFrame(window).locator('.cm-content');
const viewTab = (window: Page, name: string) => window.locator('button.view-tab', { hasText: name });
const selectedRow = (window: Page) => window.locator('.tree-row.selected');

async function chooseFormat(window: Page, label: string): Promise<void> {
  await format(window).click();
  await window.getByRole('option', { name: label, exact: true }).click();
}

async function copiedCode(app: ElectronApplication, window: Page): Promise<string> {
  let code = '';
  await keepingClipboard(app, async () => {
    await panel(window).getByTestId('copy-code').click();
    await expect(panel(window).getByTestId('copy-code')).toHaveText('Copied');
    code = await clipboardText(app);
  });
  return code;
}

/** The elements, attributes and values of a FetchXML, whatever quotes and references the text uses. */
function meaningOf(window: Page, xml: string): Promise<string> {
  return window.evaluate(text => {
    const document = new DOMParser().parseFromString(text, 'application/xml');
    if (document.getElementsByTagName('parsererror').length) return `not XML: ${text}`;
    const walk = (element: Element): unknown => [
      element.tagName,
      [...element.attributes].map(({ name, value }) => [name, value]).sort(),
      element.children.length ? [...element.children].map(walk) : element.textContent!.trim()
    ];
    return JSON.stringify(walk(document.documentElement));
  }, xml);
}

// `loadQuery` of the helpers looks for one editor, and the panel is another one
async function loadQuery(window: Page, xml: string): Promise<void> {
  await replaceEditorText(editor(window), xml);
  await parse(window);
}

const resize = (app: ElectronApplication, width: number) =>
  app.evaluate(({ BrowserWindow }, value) => BrowserWindow.getAllWindows()[0].setSize(value, 816), width);

test.describe('PER-350 the Code panel', () => {
  test.use({ disposableProfile: true });

  test('the query is shown as code that follows it, says the same and is copied; the choice stays over a restart',
    async ({ app, window, network, profileDir }) => {
      test.setTimeout(300_000);
      await expectEnvironment(window);
      await loadQuery(window,USERS);
      await expect(panel(window)).toHaveCount(0);

      await toggle(window).click();
      await expect(toggle(window)).toHaveAttribute('aria-pressed', 'true');
      await expect(code(window)).toContainText('var fetchXml = @"<fetch');
      await expect(editor(window)).toBeVisible();

      const csharp = await copiedCode(app, window);
      expect(csharp).toContain('var result = service.RetrieveMultiple(new FetchExpression(fetchXml));');
      const fromCSharp = /@"((?:[^"]|"")*)"/.exec(csharp)![1].replace(/""/g, '"');
      expect(await meaningOf(window, fromCSharp)).toBe(await meaningOf(window, USERS));

      await chooseFormat(window, 'JavaScript');
      await expect(code(window)).toContainText('const fetchXml = `<fetch');
      const javascript = await copiedCode(app, window);
      const fromJavaScript = await window.evaluate(literal => {
        // What JavaScript reads from a template literal without placeholders
        const body = literal.slice(literal.indexOf('`') + 1, literal.lastIndexOf('`'));
        return body.replace(/\\(\\|`|\$)/g, '$1');
      }, javascript);
      expect(await meaningOf(window, fromJavaScript)).toBe(await meaningOf(window, USERS));

      await chooseFormat(window, 'Power Platform CLI');
      await expect(code(window)).toContainText('pac env fetch --environment https://');
      const command = await copiedCode(app, window);
      expect(command).not.toContain('\n');
      const quoted = /--xml "(.*)"$/.exec(command)![1];
      expect(quoted).not.toMatch(/["%$`!\\]/);
      expect(await meaningOf(window, quoted)).toBe(await meaningOf(window, USERS));

      await chooseFormat(window, 'C# QueryExpression');
      await expect(code(window)).toContainText('var query = new QueryExpression("systemuser")', { timeout: METADATA_WAIT });
      await expect(code(window)).toContainText('TopCount = 3');
      await expect(code(window)).toContainText('query.AddOrder("systemuserid", OrderType.Ascending);');
      await expect(code(window)).toContainText('"isdisabled", ConditionOperator.Equal, false);');

      await loadQuery(window,MORE_USERS);
      await expect(code(window)).toContainText('ColumnSet = new ColumnSet("fullname", "createdon")');
      await expect(code(window)).not.toContainText('isdisabled');

      await network.closeApp();
      const restarted = await launchApp(profileDir);
      try {
        const next = await restarted.firstWindow();
        await next.waitForLoadState('domcontentloaded');
        await expectEnvironment(next);
        await expect(toggle(next)).toHaveAttribute('aria-pressed', 'true');
        await expect(format(next)).toHaveText(/C# QueryExpression/);
        await expect(code(next)).toContainText('new ColumnSet("fullname", "createdon")', { timeout: METADATA_WAIT });
      } finally {
        await restarted.close();
      }
    });

  test('a query that cannot be expressed or has errors shows why, and leads to the node', async ({ app, window }) => {
    test.setTimeout(300_000);
    await expectEnvironment(window);
    await toggle(window).click();
    await expect(panel(window)).toContainText('Choose an entity to see the code.');
    await expect(panel(window).getByTestId('copy-code')).toBeDisabled();

    // The notice stands over a state without code too
    await replaceEditorText(editor(window),USERS);
    await expect(panel(window)).toContainText(UNPARSED);
    await expect(panel(window)).toContainText('Choose an entity to see the code.');
    await expect(panel(window).getByRole('button', { name: 'Parse' })).toHaveCount(0);
    await resize(app, 960);
    await panel(window).getByRole('button', { name: 'Parse' }).click();
    await expect(code(window)).toContainText('isdisabled');
    await expect(panel(window)).not.toContainText('unparsed edits');
    await resize(app, 1536);
    await expect(editor(window)).toBeVisible();

    await loadQuery(window,DISTINCT_COUNT);
    await chooseFormat(window, 'C# QueryExpression');
    await expect(panel(window)).toContainText('QueryExpression cannot express this query');
    await expect(panel(window).getByTestId('copy-code')).toBeDisabled();
    // The reasons are about the query, not about the text that was typed since
    await replaceEditorText(editor(window),MORE_USERS);
    await expect(panel(window)).toContainText(UNPARSED);
    await expect(panel(window)).toContainText('QueryExpression cannot express this query');
    await window.keyboard.press('ControlOrMeta+Z');
    await expect(panel(window)).not.toContainText('unparsed edits');
    await window.locator('.tree-row', { hasText: 'Aggregate' }).first().click();
    await panel(window).getByRole('button', { name: /Distinct count has no counterpart/ }).click();
    await expect(selectedRow(window)).toContainText('countcolumn distinct');
    await expect(window.locator('[data-tree]')).toBeFocused();

    await panel(window).getByRole('button', { name: 'Use C# FetchExpression' }).click();
    await expect(code(window)).toContainText(`distinct='true'`);
    await expect(format(window)).toBeFocused();

    await loadQuery(window,UNKNOWN_COLUMN);
    await expect(panel(window)).toContainText('The query has 1 error. Dataverse may reject this code.', { timeout: METADATA_WAIT });
    await expect(code(window)).toContainText('nosuchcolumn');
    await panel(window).getByRole('button', { name: 'Show first' }).click();
    await expect(selectedRow(window)).toContainText('nosuchcolumn');

    await chooseFormat(window, 'C# QueryExpression');
    await expect(panel(window)).toContainText('Fix 1 error to see the code');
    await expect(code(window)).toHaveCount(0);
  });

  test('unparsed edits are told, and in a narrow window the panel lies over the editor', async ({ app, window }) => {
    test.setTimeout(300_000);
    await expectEnvironment(window);
    await loadQuery(window,USERS);
    await toggle(window).click();
    await expect(code(window)).toContainText('isdisabled');

    await replaceEditorText(editor(window),MORE_USERS);
    await expect(panel(window)).toContainText('The XML editor has unparsed edits. This code is older.');
    await expect(code(window)).toContainText('isdisabled');
    await expect(panel(window).getByRole('button', { name: 'Parse' })).toHaveCount(0);

    // The splitter moves by the keyboard
    const splitter = window.getByRole('separator', { name: 'Resize the code panel' });
    const widthBefore = (await panel(window).boundingBox())!.width;
    await splitter.focus();
    for (let step = 0; step < 5; step++) await window.keyboard.press('ArrowLeft');
    await expect.poll(async () => (await panel(window).boundingBox())!.width).toBeGreaterThan(widthBefore);

    await resize(app, 960);
    await expect(editorFrame(window)).toHaveAttribute('inert', '');
    await expect(editor(window)).toBeHidden();
    await expect(splitter).toBeHidden();
    await panel(window).getByRole('button', { name: 'Parse' }).click();
    await expect(code(window)).toContainText('createdon');
    await expect(panel(window)).not.toContainText('unparsed edits');
    await expect(format(window)).toBeFocused();

    // The Xml tab, pressed while it is shown, takes the panel away
    await viewTab(window, 'Xml').click();
    await expect(panel(window)).toHaveCount(0);
    await expect(editor(window)).toBeVisible();
    await expect(toggle(window)).toHaveAttribute('aria-pressed', 'false');

    // Text that cannot be parsed is shown, so the panel goes
    await replaceEditorText(editor(window),'<fetch><entity');
    await toggle(window).click();
    await panel(window).getByRole('button', { name: 'Parse' }).click();
    await expect(panel(window)).toHaveCount(0);
    await expect(editor(window)).toBeVisible();

    await resize(app, 1536);
    await toggle(window).click();
    await expect(editor(window)).toBeVisible();
    await expect(panel(window)).toBeVisible();
    await expect(editorFrame(window)).not.toHaveAttribute('inert');
    await viewTab(window, 'Result').click();
    await expect(panel(window)).toBeHidden();
    await viewTab(window, 'Xml').click();
    await expect(panel(window)).toBeVisible();
  });

  test('a column list that failed is asked for again, and the panel says that it is loading', async ({ window }) => {
    test.setTimeout(300_000);
    let refuse = true;
    const held: Route[] = [];
    await window.route(columnList('systemuser'), route => refuse
      ? route.fulfill({ status: 403, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{}' })
      : void held.push(route));
    await expectEnvironment(window);
    await loadQuery(window,USERS);
    await dismissErrorDialog(window);
    await toggle(window).click();
    await chooseFormat(window, 'C# QueryExpression');
    await expect(panel(window)).toContainText('Could not load the column types of systemuser.', { timeout: METADATA_WAIT });

    refuse = false;
    await panel(window).getByRole('button', { name: 'Try again' }).click();
    await expect(panel(window)).toContainText('Loading the column types of systemuser…');
    await expect(format(window)).toBeFocused();
    await expect.poll(() => held.length).toBeGreaterThan(0);
    await Promise.all(held.map(route => route.continue()));
    await expect(code(window)).toContainText('var query = new QueryExpression("systemuser")', { timeout: METADATA_WAIT });
  });

  test('in a narrow window an opened query keeps the panel, and one that cannot be read takes it away',
    async ({ app, window }, testInfo) => {
      test.setTimeout(300_000);
      const fileOf = (name: string, xml: string) => {
        const file = testInfo.outputPath(`${name}.xml`);
        fs.writeFileSync(file, xml);
        return file;
      };
      const moreUsers = fileOf('more-users', MORE_USERS);
      const broken = fileOf('broken', '<fetch><entity');
      // Every tab has its own page: only the one on the screen counts
      const shownViewTab = (name: string) => window.locator('button.view-tab:visible', { hasText: name });
      const shownEditor = window.locator('[data-pane="editor"] .cm-content:visible');
      const pickFile = async (open: () => Promise<void>, file: string) => {
        const chooser = window.waitForEvent('filechooser');
        await open();
        await (await chooser).setFiles(file);
      };
      const openFile = (file: string) => pickFile(async () => {
        await window.locator('[data-testid="open-menu"]:visible').click();
        await window.getByTestId('open-xml-file').click();
      }, file);
      const incoming = testInfo.outputPath('incoming.json');
      fs.writeFileSync(incoming, JSON.stringify({
        format: 'power-explorer-saved-queries',
        version: 1,
        queries: [{ name: 'e2e users', folder: '', xml: USERS, environment: null, modifiedAt: Date.now() }]
      }));

      await expectEnvironment(window);
      await resize(app, 960);
      await toggle(window).click();

      // A saved query into this tab, which holds nothing, from the Result tab
      await shownViewTab('Result').click();
      await expect(panel(window)).toHaveCount(0);
      await window.keyboard.press('ControlOrMeta+Shift+O');
      const list = window.getByRole('dialog', { name: 'Saved queries' });
      await pickFile(() => list.getByRole('button', { name: 'Import…', exact: true }).click(), incoming);
      await list.locator('.view-row').filter({ hasText: 'e2e users' }).click();
      await expect(list).toHaveCount(0);
      await expect(code(window)).toContainText('isdisabled');
      await expect(tabs(window)).toHaveCount(1);
      await expect(shownEditor).toHaveCount(0);

      // The tab has a query: the file opens in a new one
      await openFile(moreUsers);
      await expect(tabs(window)).toHaveCount(2);
      await expect(code(window)).toContainText('createdon');
      await expect(code(window)).not.toContainText('isdisabled');
      await expect(shownEditor).toHaveCount(0);

      await openFile(broken);
      await expect(tabs(window)).toHaveCount(3);
      await expect(window.getByText(/Could not read the query of “broken”/)).toBeVisible();
      await expect(panel(window)).toHaveCount(0);
      await expect(shownEditor).toContainText('<fetch><entity');
      await expect(shownEditor).toBeFocused();
    });
});

const SQL_QUERY = '<fetch top="3"><entity name="systemuser"><attribute name="fullname"/><filter>'
  + '<condition attribute="isdisabled" operator="eq" value="0"/><condition attribute="systemuserid" operator="eq-userid"/></filter>'
  + '<link-entity name="businessunit" from="businessunitid" to="businessunitid" link-type="outer" alias="unit">'
  + '<attribute name="name"/><filter><condition attribute="isdisabled" operator="eq" value="0"/></filter></link-entity></entity></fetch>';
const SQL_TEXT = `DECLARE @userId uniqueidentifier; -- your user id

SELECT TOP 3
    systemuser.fullname,
    unit.name
FROM systemuser
LEFT OUTER JOIN businessunit AS unit
    ON unit.businessunitid = systemuser.businessunitid
    AND unit.isdisabled = 0
WHERE
    systemuser.isdisabled = 0
    AND systemuser.systemuserid = @userId
ORDER BY
    systemuser.systemuserid -- FetchXML sorts by the primary key when there is no order
;`;

test.describe('PER-352 the query as SQL', () => {
  test.use({ disposableProfile: true });

  test('the SQL of a query is shown with a warning that it is for reading, and is copied', async ({ app, window }) => {
    test.setTimeout(300_000);
    await expectEnvironment(window);
    await loadQuery(window,SQL_QUERY);
    await toggle(window).click();
    await chooseFormat(window, 'SQL');

    // The values and the key come from the metadata of the two tables
    await expect(code(window)).toContainText('AND unit.isdisabled = 0', { timeout: METADATA_WAIT });
    await expect(panel(window))
      .toContainText('This SQL is for reading. It may not run on the Dataverse SQL endpoint as it is.');
    expect((await copiedCode(app, window)).replace(/\r\n/g, '\n')).toBe(SQL_TEXT);
  });
});

test.describe('PER-386 the Code panel names nodes as the tree does', () => {
  // The names setting stays in the copy of the profile
  test.use({ disposableProfile: true });

  test('with display names in the tree, the panel lists a node with an error under the same name', async ({ window }) => {
    await expectEnvironment(window);
    await loadQuery(window,
      '<fetch top="3"><entity name="systemuser"><filter><condition attribute="createdon" operator="eq"/></filter></entity></fetch>');
    const settings = await openSettings(window, 'Query builder');
    await settings.getByRole('group', { name: 'Names in the tree' }).getByRole('button', { name: 'Display', exact: true }).click();
    await window.keyboard.press('Escape');
    await expect(window.locator('.tree-row', { hasText: 'Created On' })).toBeVisible({ timeout: METADATA_WAIT });

    await toggle(window).click();
    await chooseFormat(window, 'C# QueryExpression');

    await expect(panel(window).getByRole('button', { name: /Created On/ })).toBeVisible({ timeout: METADATA_WAIT });
  });
});
