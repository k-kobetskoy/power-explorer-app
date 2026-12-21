import { Locator, Page } from '@playwright/test';
import { loadQuery, nodeRow, selectRow, setSkipValidation, toast, treeRow } from '../support/builder';
import { editorText, parse, setEditorText, withoutWhitespace } from '../support/editor';
import { expect, test } from '../support/fixtures';

const renderedXml = async (window: Page) => withoutWhitespace(await editorText(window));
const fetchRow = (window: Page): Locator => window.locator('.tree-row').first();
const errorIcon = (row: Locator): Locator => row.locator('.error-icon');
// A node shows no error until its check has answered, so a test that expects no icon waits for Execute first
const execute = (window: Page): Locator => window.getByRole('button', { name: 'Execute' });

test.describe('PER-72 all-attributes', () => {
  test('<all-attributes/> is accepted by Parse, shown in the tree and rendered back', async ({ app, window }) => {
    const xml = '<fetch top="5"><entity name="systemuser"><all-attributes/></entity></fetch>';
    await loadQuery(app, window, xml);

    await expect(treeRow(window, 'systemuser')).toBeVisible();
    await expect(treeRow(window, 'All Attributes')).toBeVisible();
    await expect(toast(window)).toHaveCount(0);
    await expect.poll(() => renderedXml(window)).toBe(withoutWhitespace(xml));

    await selectRow(window, 'All Attributes');
    await expect(window.getByText('Returns all columns of this entity.')).toBeVisible();
  });
});

test.describe('PER-73 top, count and page are checked', () => {
  for (const [name, value] of [['top', '0'], ['top', '5001'], ['top', 'abc'], ['count', '0'], ['page', '0']]) {
    test(`${name}="${value}" from the XML marks the Fetch node`, async ({ app, window }) => {
      await loadQuery(app, window, `<fetch ${name}="${value}"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>`);

      await expect(treeRow(window, 'systemuser')).toBeVisible();
      await expect(errorIcon(fetchRow(window))).toBeVisible();
    });
  }

  test('top="5000" is valid', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch top="5000"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>');

    await expect(treeRow(window, 'systemuser')).toBeVisible();
    await expect(execute(window)).toBeEnabled({ timeout: 60_000 });
    await expect(errorIcon(fetchRow(window))).toHaveCount(0);
  });

  test('count="5000" and page="1" are valid', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch count="5000" page="1"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>');

    await expect(treeRow(window, 'systemuser')).toBeVisible();
    await expect(execute(window)).toBeEnabled({ timeout: 60_000 });
    await expect(errorIcon(fetchRow(window))).toHaveCount(0);
  });

  test('the Fetch form says what is wrong with Top', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch top="5001"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>');

    await selectRow(window, 'systemuser');
    await fetchRow(window).click();
    await expect(window.locator('#error-top')).toBeVisible();
  });
});

test.describe('PER-133 fetch form values', () => {
  test('top="0" from the XML is kept by the tree and the rendered XML', async ({ app, window }) => {
    const xml = '<fetch top="0"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>';
    await loadQuery(app, window, xml);

    await expect(fetchRow(window)).toContainText('Top:0');
    await expect.poll(() => renderedXml(window)).toBe(withoutWhitespace(xml));
  });

  test('datasource="retained" is shown with its label and kept in the XML', async ({ app, window }) => {
    const xml = '<fetch datasource="retained"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>';
    await loadQuery(app, window, xml);

    await fetchRow(window).click();
    await window.getByRole('button', { name: 'Advanced Options' }).click();
    await expect(window.locator('#root-data-source')).toContainText('Retained (long-term retention)');
    await expect.poll(() => renderedXml(window)).toBe(withoutWhitespace(xml));
  });
});

test.describe('PER-130 malformed XML is rejected', () => {
  const valid = '<fetch top="5"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>';

  test('a repeated XML attribute cancels Parse and leaves the tree as it was', async ({ app, window }) => {
    await loadQuery(app, window, valid);
    await expect(treeRow(window, 'fullname')).toBeVisible();

    await loadQuery(app, window, '<fetch><entity name="account" name="contact"/></fetch>');

    await expect(toast(window).first()).toContainText(/Parse cancelled/);
    await expect(toast(window).first()).toContainText(/duplicate/i);
    await expect(treeRow(window, 'fullname')).toBeVisible();
  });

  test('a character reference that is not an XML character cancels Parse', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch><entity name="systemuser"><filter><condition attribute="fullname" operator="eq" value="&#0;"/></filter></entity></fetch>');

    await expect(toast(window).first()).toContainText(/Parse cancelled/);
  });

  test('a line break in an attribute value survives the round trip', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch><entity name="systemuser"><filter><condition attribute="fullname" operator="eq" value="x&#10;y"/></filter></entity></fetch>');
    await expect(treeRow(window, 'fullname')).toBeVisible();

    await expect.poll(() => renderedXml(window)).toContain('value="x&#10;y"');
  });

  test('valuenodeinnertext cannot be written as an XML attribute even with Skip validation', async ({ app, window }) => {
    await setSkipValidation(window, true);
    await loadQuery(app, window,
      '<fetch><entity name="systemuser"><filter><condition attribute="fullname" operator="in"><value valuenodeinnertext="z">1</value></condition></filter></entity></fetch>');

    await expect(toast(window).first()).toContainText(/Parse cancelled/);
  });
});

test.describe('PER-131 usertimezone', () => {
  test('usertimezone="false" on an attribute is kept in the rendered XML', async ({ app, window }) => {
    await loadQuery(app, window,
      '<fetch aggregate="true"><entity name="systemuser"><attribute name="createdon" groupby="true" dategrouping="month" alias="m" usertimezone="false"/></entity></fetch>');

    await expect(treeRow(window, 'createdon')).toBeVisible();
    await expect.poll(() => renderedXml(window)).toContain('usertimezone="false"');
  });
});

test.describe('PER-132 boolean flags', () => {
  test('1 is shown as an enabled flag and stays 1 in the XML', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch distinct="1" aggregate="1" returntotalrecordcount="1"><entity name="systemuser"><attribute name="fullname" groupby="1"/></entity></fetch>');

    await fetchRow(window).click();
    await expect(window.locator('#distinct-checkbox')).toBeChecked();
    await expect(window.locator('#aggregate-checkbox')).toBeChecked();
    await expect(window.locator('#total-records-count-checkbox')).toBeChecked();
    await expect.poll(() => renderedXml(window)).toContain('distinct="1"');
  });

  test('an attribute with an aggregate needs Aggregate on the Fetch node, in both directions', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch><entity name="systemuser"><attribute name="fullname" alias="c" aggregate="count"/></entity></fetch>');
    const attribute = treeRow(window, 'fullname');
    await expect(errorIcon(attribute)).toBeVisible();

    await fetchRow(window).click();
    await window.locator('#aggregate-checkbox').click();
    await expect(execute(window)).toBeEnabled({ timeout: 60_000 });
    await expect(errorIcon(attribute)).toHaveCount(0);

    await window.locator('#aggregate-checkbox').click();
    await expect(errorIcon(attribute)).toBeVisible();
  });

  test('groupby="false" in a query without aggregate is valid', async ({ app, window }) => {
    await loadQuery(app, window, '<fetch><entity name="systemuser"><attribute name="fullname" groupby="false"/></entity></fetch>');

    await expect(treeRow(window, 'fullname')).toBeVisible();
    await expect(execute(window)).toBeEnabled({ timeout: 60_000 });
    await expect(errorIcon(treeRow(window, 'fullname'))).toHaveCount(0);
  });

  test('a flag that is not a boolean and a filter type that is not and/or are errors', async ({ app, window }) => {
    await loadQuery(app, window,
      '<fetch><entity name="systemuser"><attribute name="fullname"/><order attribute="fullname" descending="yes"/><filter type="AND"><condition attribute="fullname" operator="eq" value="a"/></filter></entity></fetch>');

    await expect(errorIcon(nodeRow(window, 'order'))).toBeVisible();
    await expect(errorIcon(nodeRow(window, 'filter'))).toBeVisible();
  });

  test('descending="1" and a valid and/or filter are accepted', async ({ app, window }) => {
    await loadQuery(app, window,
      '<fetch><entity name="systemuser"><attribute name="fullname"/><order attribute="fullname" descending="1"/><filter type="or"><condition attribute="fullname" operator="eq" value="a"/></filter></entity></fetch>');

    await expect(nodeRow(window, 'filter')).toBeVisible();
    await expect(execute(window)).toBeEnabled({ timeout: 60_000 });
    await expect(window.locator('.tree-row .error-icon')).toHaveCount(0);
  });
});

test.describe('PER-129 XML editor', () => {
  const longQuery = `<fetch top="5"><entity name="systemuser">${
    Array.from({ length: 60 }, (_, index) => `<attribute name="column${index}"/>`).join('')}</entity></fetch>`;

  test('the scroll position survives a render caused by the form', async ({ app, window }) => {
    await loadQuery(app, window, longQuery);
    await fetchRow(window).click();

    const scroller = window.locator('.cm-scroller');
    await expect.poll(() => scroller.evaluate(element => element.scrollHeight - element.clientHeight)).toBeGreaterThan(300);
    await scroller.evaluate(element => { element.scrollTop = 300; });

    await window.locator('#root-top').fill('6');
    await expect.poll(() => editorText(window).then(text => text.includes('top="6"'))).toBe(true);

    expect(await scroller.evaluate(element => element.scrollTop)).toBeGreaterThan(200);
  });

  // PER-177: the editor has no text history after Parse, so Ctrl+Z goes to the history of the builder, where Parse is one step
  test('Ctrl+Z right after Parse undoes the Parse in the builder, once, and the editor shows the same query as the tree', async ({ app, window }) => {
    const xml = '<fetch top="5"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>';
    await loadQuery(app, window, xml);
    await expect.poll(() => renderedXml(window)).toBe(withoutWhitespace(xml));

    await window.locator('.cm-content').click();
    await window.keyboard.press('ControlOrMeta+Z');
    await expect.poll(() => renderedXml(window)).not.toContain('fullname');
    await expect(window.locator('.tree-row', { hasText: 'fullname' })).toHaveCount(0);

    await window.keyboard.press('ControlOrMeta+Z');
    expect(await renderedXml(window)).not.toContain('fullname');

    await window.keyboard.press('ControlOrMeta+Y');
    await expect.poll(() => renderedXml(window)).toBe(withoutWhitespace(xml));
  });

  test('toggling Skip validation changes the underline without typing', async ({ app, window }) => {
    await setEditorText(app, window, '<fetch><entity name="account" foo="1" /></fetch>');
    await expect(window.locator('.cm-lintRange-error').first()).toBeVisible();

    await setSkipValidation(window, true);
    await expect(window.locator('.cm-lintRange-warning').first()).toBeVisible();
    await expect(window.locator('.cm-lintRange-error')).toHaveCount(0);

    await setSkipValidation(window, false);
    await expect(window.locator('.cm-lintRange-error').first()).toBeVisible();
  });

  test('completion inside <fetch> offers entity', async ({ app, window }) => {
    await setEditorText(app, window, '<fetch></fetch>');
    await window.keyboard.press('Control+Home');
    for (let step = 0; step < '<fetch>'.length; step++) {
      await window.keyboard.press('ArrowRight');
    }
    await window.keyboard.type('<e');
    await window.keyboard.press('Control+Space');

    await expect(window.locator('.cm-tooltip-autocomplete')).toContainText('entity');
  });
});

test.describe('PER-125 text in an element that does not hold text', () => {
  const xml = '<fetch><entity name="systemuser"><filter><condition attribute="fullname" operator="eq">hello</condition></filter></entity></fetch>';

  test('the text is underlined as a warning, and Parse still loads the query and shows the dropped text', async ({ app, window }) => {
    await setEditorText(app, window, xml);
    await expect(window.locator('.cm-lintRange-warning').first()).toBeVisible();
    await expect(window.locator('.cm-lintRange-error')).toHaveCount(0);

    await parse(window);

    await expect(treeRow(window, 'systemuser')).toBeVisible();
    await expect(treeRow(window, 'fullname')).toBeVisible();
    await expect(toast(window).first()).toContainText('Parsed with a warning');
    await expect(toast(window).first()).toContainText('"hello" inside <condition> is ignored');
    await expect.poll(() => renderedXml(window)).not.toContain('hello');
  });

  test('no warning for the text of <value>', async ({ app, window }) => {
    await loadQuery(app, window,
      '<fetch><entity name="systemuser"><filter><condition attribute="fullname" operator="in"><value>a</value></condition></filter></entity></fetch>');

    await expect(treeRow(window, 'systemuser')).toBeVisible();
    await expect(window.locator('.cm-lintRange-warning')).toHaveCount(0);
    await expect(toast(window)).toHaveCount(0);
  });
});

test.describe('PER-124 errors for a tag that is not closed or has a lost quote', () => {
  const valid = '<fetch top="5"><entity name="systemuser"><attribute name="fullname"/></entity></fetch>';

  test('a tag that is not closed is named, with the line it opens on, and the tree stays as it was', async ({ app, window }) => {
    await loadQuery(app, window, valid);
    await expect(treeRow(window, 'fullname')).toBeVisible();

    await loadQuery(app, window, '<fetch>\n  <entity name="systemuser">\n    <attribute name="fullname">\n</fetch>');

    await expect(toast(window).first()).toContainText('Parse cancelled. Line 3: <attribute> is not closed. (and 1 more)');
    await expect(treeRow(window, 'fullname')).toBeVisible();
  });

  test('a lost quote is reported on its own line with the attribute and the tag, and the tree stays as it was', async ({ app, window }) => {
    await loadQuery(app, window, valid);
    await expect(treeRow(window, 'fullname')).toBeVisible();

    await loadQuery(app, window, '<fetch>\n  <entity name="systemuser>\n    <attribute name="fullname"/>\n  </entity>\n</fetch>');

    await expect(toast(window).first()).toContainText('Parse cancelled. Line 2: attribute name on <entity> has a missing quote.');
    await expect(treeRow(window, 'fullname')).toBeVisible();
  });
});

test.describe('PER-122 spaces and line breaks around the text of <value>', () => {
  const inCondition = (values: string) =>
    `<fetch><entity name="systemuser"><filter><condition attribute="fullname" operator="in">${values}</condition></filter></entity></fetch>`;

  test('spaces on the edges of a value are kept by Parse and written back as they are', async ({ app, window }) => {
    await loadQuery(app, window, inCondition('<value>&#32;padded&#32;</value>'));

    await expect(treeRow(window, 'systemuser')).toBeVisible();
    await expect.poll(() => editorText(window)).toContain('<value> padded </value>');
  });

  test('a value that is formatted over several lines is read without its indentation', async ({ app, window }) => {
    await loadQuery(app, window, inCondition('\n<value>\n    x\n  </value>\n'));

    await expect(treeRow(window, 'systemuser')).toBeVisible();
    await expect.poll(() => editorText(window)).toContain('<value>x</value>');
  });

  test('a line break written as a reference is kept and shown as a reference', async ({ app, window }) => {
    await loadQuery(app, window, inCondition('<value>&#10;x</value>'));

    await expect(treeRow(window, 'systemuser')).toBeVisible();
    await expect.poll(() => editorText(window)).toContain('<value>&#10;x</value>');
  });
});

test.describe('PER-123 comments in the query are kept', () => {
  const commented = [
    '<!-- top -->',
    '<fetch top="3">',
    '  <entity name="systemuser">',
    '    <attribute name="fullname" /> <!-- the name -->',
    '    <!-- last in the entity -->',
    '  </entity>',
    '</fetch>',
    '<!-- end -->'
  ].join('\n');
  const mark = (window: Page): Locator => window.locator('[data-testid="unparsed-edits-mark"]');

  test('Parse keeps every comment where it was, shows no "Unparsed edits", and a second Parse changes nothing', async ({ app, window }) => {
    await loadQuery(app, window, commented);

    await expect(treeRow(window, 'fullname')).toBeVisible();
    await expect.poll(() => editorText(window).then(withoutWhitespace)).toBe(withoutWhitespace(commented));
    await expect(mark(window)).toHaveText('');
    await expect(window.locator('.cm-lintRange-warning')).toHaveCount(0);
    await expect(toast(window)).toHaveCount(0);

    await parse(window);
    await expect(treeRow(window, 'fullname')).toBeVisible();
    expect(withoutWhitespace(await editorText(window))).toBe(withoutWhitespace(commented));
  });

  test('a comment that sat before an element moves with it when Parse sorts the children', async ({ app, window }) => {
    await loadQuery(app, window,
      '<fetch top="3"><entity name="systemuser"><filter />\n<!-- about the order -->\n<order attribute="fullname" /><attribute name="fullname" /></entity></fetch>');

    await expect(treeRow(window, 'fullname').first()).toBeVisible();
    await expect.poll(() => editorText(window).then(withoutWhitespace)).toBe(withoutWhitespace(
      '<fetch top="3"><entity name="systemuser"><!-- about the order --><order attribute="fullname" /><attribute name="fullname" /><filter /></entity></fetch>'));
  });

  test('an XML declaration is underlined, removed by Parse and named in the warning', async ({ app, window }) => {
    await setEditorText(app, window, `<?xml version="1.0"?>\n${commented}`);
    await expect(window.locator('.cm-lintRange-warning').first()).toBeVisible();
    await expect(window.locator('.cm-lintRange-error')).toHaveCount(0);

    await parse(window);

    await expect(treeRow(window, 'fullname')).toBeVisible();
    await expect(toast(window).first()).toContainText('Parsed with a warning');
    await expect(toast(window).first()).toContainText('The XML declaration');
    await expect.poll(() => editorText(window)).not.toContain('<?xml');
    expect(withoutWhitespace(await editorText(window))).toBe(withoutWhitespace(commented));
  });

  test('a query with comments runs, and the editor still shows the comments', async ({ app, window }) => {
    await loadQuery(app, window, commented);
    await expect(treeRow(window, 'fullname')).toBeVisible();

    await execute(window).click();
    await window.locator('button.view-tab', { hasText: 'Result' }).click();

    await expect(window.locator('tr.result-row').first()).toBeVisible({ timeout: 60_000 });
    await expect(window.locator('.error-message')).toHaveCount(0);

    await window.locator('button.view-tab', { hasText: 'Xml' }).click();
    expect(withoutWhitespace(await editorText(window))).toBe(withoutWhitespace(commented));
  });
});
