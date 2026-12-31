import { Lookup, Metadata, NO_METADATA } from '../core/metadata';
import { CONDITION_OPERATORS, OperatorDefinition } from '../models/constants/condition-operators';
import { AttributeType } from '../models/constants/dataverse/attribute-types';
import { CodeContext } from './code-format';
import { COLUMNS, CONTEXT, METADATA, codeText, treeOf } from './code-format-testing';
import { SQL_FORMAT } from './sql';
import { RESERVED_WORDS } from './sql-text';

const convert = (xml: string, context: CodeContext = CONTEXT) => SQL_FORMAT.convert(treeOf(xml), context);
const sql = (xml: string, context?: CodeContext): string => codeText(convert(xml, context));
const lines = (...all: string[]): string => all.join('\n');

const account = (content: string, fetch = ''): string => `<fetch${fetch}><entity name="account">${content}</entity></fetch>`;
const named = '<attribute name="name"/>';
const filtered = (conditions: string, type = 'and'): string => `<filter type="${type}">${conditions}</filter>`;
const where = (condition: string): string => account(named + filtered(condition));
const is = (attribute: string, operator: string, ...values: string[]): string => values.length > 1
  ? `<condition attribute="${attribute}" operator="${operator}">${values.map(value => `<value>${value}</value>`).join('')}</condition>`
  : `<condition attribute="${attribute}" operator="${operator}"${values.length ? ` value="${values[0]}"` : ''}/>`;
const contact = (content = '', type = 'inner', alias = 'c'): string =>
  `<link-entity name="contact" from="parentcustomerid" to="accountid" link-type="${type}" alias="${alias}">${content}</link-entity>`;
const user = (content = '', type = 'inner', alias = 'u'): string =>
  `<link-entity name="systemuser" from="systemuserid" to="ownerid" link-type="${type}" alias="${alias}">${content}</link-entity>`;

/** The text from the line `WHERE` on, without the semicolon at the end. */
const whereOf = (text: string): string => text.slice(text.indexOf('WHERE')).replace(/\n?;$/, '');

const withLookups = (lookup: Lookup<never>): CodeContext => ({
  ...CONTEXT, metadata: { ...METADATA, entities: () => lookup, columns: () => lookup }
});

describe('SQL', () => {
  it('shows a query with columns, an outer link with a filter, filters and orders', () => {
    const xml = '<fetch top="10" distinct="true" no-lock="true"><entity name="account">'
      + '<attribute name="name"/><attribute name="revenue" alias="money"/>'
      + '<order attribute="name" descending="true"/>'
      + filtered(is('statecode', 'eq', '0') + filtered(is('name', 'like', 'A%') + is('revenue', 'gt', '1000.50'), 'or'))
      + contact('<attribute name="fullname"/><order attribute="name"/>' + filtered(is('statecode', 'eq', '0')), 'outer')
      + '</entity></fetch>';

    expect(sql(xml)).toBe(lines(
      'SELECT DISTINCT TOP 10',
      '    account.name,',
      '    account.revenue AS money,',
      '    c.fullname,',
      '    c.name -- selected for ORDER BY only: FetchXML does not return it',
      'FROM account',
      'LEFT OUTER JOIN contact AS c',
      '    ON c.parentcustomerid = account.accountid',
      '    AND c.statecode = 0',
      'WHERE',
      '    account.statecode = 0',
      '    AND (',
      `        account.name LIKE 'A%'`,
      '        OR account.revenue > 1000.50',
      '    )',
      'ORDER BY',
      '    account.name DESC,',
      '    c.name;'
    ));
  });

  it('reads the main table by its name in a condition and the link with that alias in an order (PER-428)', () => {
    const xml = account(named
      + '<order entityname="account" attribute="name"/>'
      + filtered('<condition entityname="account" attribute="name" operator="eq" value="x"/>')
      + contact('', 'inner', 'account'));

    expect(sql(xml)).toBe(lines(
      'SELECT',
      '    account.name',
      'FROM account',
      'INNER JOIN contact AS account_2',
      '    ON account_2.parentcustomerid = account.accountid',
      `WHERE account.name = 'x'`,
      'ORDER BY',
      '    account_2.name;'
    ));
  });

  it('shows an aggregate by month', () => {
    const xml = account(
      '<attribute name="createdon" alias="month" groupby="true" dategrouping="month"/>'
      + '<attribute name="revenue" alias="total" aggregate="sum"/>'
      + '<attribute name="accountid" alias="accounts" aggregate="count"/>'
      + '<order alias="month"/>', ' aggregate="true"');

    expect(sql(xml)).toBe(lines(
      '-- FetchXML reads a day or a time without a zone in your time zone. SQL on Dataverse has UTC.',
      '',
      'SELECT',
      '    MONTH(createdon) AS month, -- grouped in your time zone',
      '    SUM(revenue) AS total,',
      '    COUNT(*) AS accounts',
      'FROM account',
      'GROUP BY',
      '    MONTH(createdon)',
      'ORDER BY',
      '    month;'
    ));
  });

  it('shows the dates and the user of a query as variables', () => {
    const xml = where(is('createdon', 'last-x-days', '7') + is('ownerid', 'eq-userid'));

    expect(sql(xml)).toBe(lines(
      '-- FetchXML reads a day or a time without a zone in your time zone. SQL on Dataverse has UTC.',
      'DECLARE @userId uniqueidentifier; -- your user id',
      'DECLARE @now datetime = GETUTCDATE(); -- now, in UTC',
      'DECLARE @today date = GETUTCDATE(); -- today: FetchXML takes the day of your time zone',
      '',
      'SELECT',
      '    name',
      'FROM account',
      'WHERE',
      '    createdon >= DATEADD(day, -7, @today) AND createdon <= @now -- last-x-days 7',
      '    AND ownerid = @userId;'
    ));
  });

  describe('columns', () => {
    it.each([
      ['no attributes', '', 'SELECT\n    *\nFROM account'],
      ['all attributes', '<all-attributes/>', 'SELECT\n    *\nFROM account'],
      ['a link without columns', contact(), 'SELECT\n    account.*\nFROM account'],
      ['all attributes of a link', contact('<all-attributes/>'), 'SELECT\n    account.*,\n    c.*\nFROM account'],
      ['a column of a link only, which leaves the key', contact('<attribute name="fullname"/>'),
        'SELECT\n    account.accountid,\n    c.fullname\nFROM account']
    ])('takes %s', (_, content, expected) => {
      expect(sql(account(content))).toContain(expected);
    });
  });

  describe('operators', () => {
    it.each([
      [is('name', 'eq', 'x'), `name = 'x'`],
      [is('name', 'ne', 'x'), `(name <> 'x' OR name IS NULL)`],
      [is('name', 'neq', 'x'), `(name <> 'x' OR name IS NULL)`],
      [is('revenue', 'gt', '+5'), 'revenue > 5'],
      [is('revenue', 'ge', '.5'), 'revenue >= 0.5'],
      [is('numberofemployees', 'lt', '007'), 'numberofemployees < 7'],
      [is('versionnumber', 'le', '9223372036854775807'), 'versionnumber <= 9223372036854775807'],
      [is('donotemail', 'eq', 'true'), 'donotemail = 1'],
      [is('accountid', 'eq', '{00000000-0000-0000-0000-00000000000A}'), `accountid = '00000000-0000-0000-0000-00000000000a'`],
      [is('createdon', 'eq', '2026-01-31'), `createdon = '2026-01-31'`],
      [is('industrycode', 'in', '1', '2'), 'industrycode IN (1, 2)'],
      [is('industrycode', 'not-in', '1', '2'), '(industrycode NOT IN (1, 2) OR industrycode IS NULL)'],
      [is('revenue', 'between', '1', '2'), 'revenue BETWEEN 1 AND 2'],
      [is('revenue', 'not-between', '1', '2'), '(revenue NOT BETWEEN 1 AND 2 OR revenue IS NULL)'],
      [is('name', 'null'), 'name IS NULL'],
      [is('name', 'not-null'), 'name IS NOT NULL'],
      [is('name', 'like', '%a_[bc]'), `name LIKE '%a_[bc]'`],
      [is('name', 'not-like', 'a%'), `(name NOT LIKE 'a%' OR name IS NULL)`],
      [is('name', 'begins-with', 'a'), `name LIKE 'a%'`],
      [is('name', 'not-begin-with', 'a'), `(name NOT LIKE 'a%' OR name IS NULL)`],
      [is('name', 'ends-with', 'a'), `name LIKE '%a'`],
      [is('name', 'not-end-with', 'a'), `(name NOT LIKE '%a' OR name IS NULL)`],
      [is('createdon', 'on', '2026-01-31'), `CAST(createdon AS date) = '2026-01-31'`],
      [is('createdon', 'on-or-after', '2026-01-31'), `CAST(createdon AS date) >= '2026-01-31'`],
      [is('createdon', 'on-or-before', '2026-01-31T10:00:00'), `CAST(createdon AS date) <= CAST('2026-01-31T10:00:00' AS date)`],
      [is('name', 'eq', 'O\'Brien &quot;x&quot;'), `name = 'O''Brien "x"'`],
      [is('name', 'eq', 'Привіт'), `name = N'Привіт'`],
      [is('industrycode', 'eq', 'x'), `industrycode = 'x'`],
      ['<condition attribute="name" operator="eq" valueof="description"/>', 'name = description'],
      ['<condition attribute="name" operator="ne" valueof="description"/>', '(name <> description OR name IS NULL)']
    ])('writes %s', (condition, expected) => {
      expect(whereOf(sql(where(condition)))).toBe(`WHERE ${expected}`);
    });

    const BUSINESS_UNIT = '(SELECT businessunitid FROM systemuser WHERE systemuserid = @userId)';
    const TEAMS = '(SELECT teamid FROM teammembership WHERE systemuserid = @userId)';

    it.each([
      ['eq-userid', 'ownerid = @userId'],
      ['ne-userid', '(ownerid <> @userId OR ownerid IS NULL)'],
      ['eq-businessid', `ownerid = ${BUSINESS_UNIT}`],
      ['ne-businessid', `(ownerid <> ${BUSINESS_UNIT} OR ownerid IS NULL)`],
      ['eq-userteams', `ownerid IN ${TEAMS}`],
      ['eq-useroruserteams', `(ownerid = @userId OR ownerid IN ${TEAMS})`],
      ['eq-useroruserhierarchy',
        'eq_useroruserhierarchy(ownerid, @userId) = 1 -- eq-useroruserhierarchy: SQL has no such function'],
      ['eq-useroruserhierarchyandteams',
        'eq_useroruserhierarchyandteams(ownerid, @userId) = 1 -- eq-useroruserhierarchyandteams: SQL has no such function']
    ])('reads the user for %s', (operator, expected) => {
      const text = sql(where(is('ownerid', operator)));

      expect(text).toContain('DECLARE @userId uniqueidentifier; -- your user id');
      expect(whereOf(text)).toBe(`WHERE ${expected}`);
    });

    it('reads the language of the user as a variable', () => {
      const text = sql(where(is('numberofemployees', 'eq-userlanguage')));

      expect(text).toContain('DECLARE @userLanguage int; -- your language code');
      expect(whereOf(text)).toBe('WHERE numberofemployees = @userLanguage');
    });

    it.each([
      ['today', 'CAST(createdon AS date) = @today -- today'],
      ['yesterday', 'CAST(createdon AS date) = DATEADD(day, -1, @today) -- yesterday'],
      ['tomorrow', 'CAST(createdon AS date) = DATEADD(day, 1, @today) -- tomorrow'],
      ['this-week', 'createdon >= @weekStart AND createdon < DATEADD(week, 1, @weekStart) -- this-week'],
      ['last-week', 'createdon >= DATEADD(week, -1, @weekStart) AND createdon < @weekStart -- last-week'],
      ['next-week', 'createdon >= DATEADD(week, 1, @weekStart) AND createdon < DATEADD(week, 2, @weekStart) -- next-week'],
      ['this-month', 'YEAR(createdon) = YEAR(@today) AND MONTH(createdon) = MONTH(@today) -- this-month'],
      ['last-month', 'YEAR(createdon) = YEAR(DATEADD(month, -1, @today)) AND MONTH(createdon) = '
        + 'MONTH(DATEADD(month, -1, @today)) -- last-month'],
      ['next-month', 'YEAR(createdon) = YEAR(DATEADD(month, 1, @today)) AND MONTH(createdon) = '
        + 'MONTH(DATEADD(month, 1, @today)) -- next-month'],
      ['this-year', 'YEAR(createdon) = YEAR(@today) -- this-year'],
      ['last-year', 'YEAR(createdon) = YEAR(@today) - 1 -- last-year'],
      ['next-year', 'YEAR(createdon) = YEAR(@today) + 1 -- next-year'],
      ['last-seven-days', 'createdon >= DATEADD(day, -7, @today) AND createdon <= @now -- last-seven-days'],
      ['next-seven-days',
        'createdon >= @now AND createdon < DATEADD(day, 1, DATEADD(day, 7, @today)) -- next-seven-days, approximate']
    ])('writes %s', (operator, expected) => {
      expect(whereOf(sql(where(is('createdon', operator))))).toBe(`WHERE ${expected}`);
    });

    it.each([
      ['last-x-hours', 'createdon >= DATEADD(hour, DATEDIFF(hour, 0, @now) - 2, 0) AND createdon <= @now -- last-x-hours 2'],
      ['last-x-days', 'createdon >= DATEADD(day, -2, @today) AND createdon <= @now -- last-x-days 2'],
      ['last-x-weeks', 'createdon >= DATEADD(week, -2, @today) AND createdon <= @now -- last-x-weeks 2'],
      ['last-x-months', 'createdon >= DATEADD(month, -2, @today) AND createdon <= @now -- last-x-months 2'],
      ['last-x-years', 'createdon >= DATEADD(year, -2, @today) AND createdon <= @now -- last-x-years 2, approximate'],
      ['next-x-hours', 'createdon >= @now AND createdon < DATEADD(hour, DATEDIFF(hour, 0, @now) + 2 + 1, 0) -- next-x-hours 2'],
      ['next-x-days',
        'createdon >= @now AND createdon < DATEADD(day, 1, DATEADD(day, 2, @today)) -- next-x-days 2, approximate'],
      ['next-x-weeks',
        'createdon >= @now AND createdon < DATEADD(day, 1, DATEADD(week, 2, @today)) -- next-x-weeks 2, approximate'],
      ['next-x-months',
        'createdon >= @now AND createdon < DATEADD(day, 1, DATEADD(month, 2, @today)) -- next-x-months 2, approximate'],
      ['next-x-years',
        'createdon >= @now AND createdon < DATEADD(day, 1, DATEADD(year, 2, @today)) -- next-x-years 2, approximate'],
      ['olderthan-x-minutes', 'createdon < DATEADD(minute, -2, @now) -- olderthan-x-minutes 2'],
      ['olderthan-x-hours', 'createdon < DATEADD(hour, -2, @now) -- olderthan-x-hours 2'],
      ['olderthan-x-days', 'createdon < DATEADD(day, -2, @today) -- olderthan-x-days 2'],
      ['olderthan-x-weeks', 'createdon < DATEADD(week, -2, @today) -- olderthan-x-weeks 2'],
      ['olderthan-x-months', 'createdon < DATEADD(month, -2, @today) -- olderthan-x-months 2'],
      ['olderthan-x-years', 'createdon < DATEADD(year, -2, @today) -- olderthan-x-years 2, approximate']
    ])('writes %s', (operator, expected) => {
      expect(whereOf(sql(where(is('createdon', operator, '2'))))).toBe(`WHERE ${expected}`);
    });

    it.each([
      [is('createdon', 'this-fiscal-year'), 'this_fiscal_year(createdon) = 1 -- this-fiscal-year'],
      [is('createdon', 'last-x-fiscal-periods', '3'), 'last_x_fiscal_periods(createdon, 3) = 1 -- last-x-fiscal-periods'],
      [is('createdon', 'in-fiscal-period-and-year', '1', '2026'),
        'in_fiscal_period_and_year(createdon, 1, 2026) = 1 -- in-fiscal-period-and-year'],
      [is('accountid', 'under', '00000000-0000-0000-0000-000000000001'),
        `under(accountid, '00000000-0000-0000-0000-000000000001') = 1 -- under`],
      [is('accountid', 'eq-or-above', '00000000-0000-0000-0000-000000000001'),
        `eq_or_above(accountid, '00000000-0000-0000-0000-000000000001') = 1 -- eq-or-above`],
      [is('interests', 'contain-values', '1', '2'), 'contain_values(interests, 1, 2) = 1 -- contain-values'],
      [is('interests', 'not-contain-values', '1', '2'), 'not_contain_values(interests, 1, 2) = 1 -- not-contain-values'],
      [is('createdon', 'not-on', '2026-01-31'), `not_on(createdon, '2026-01-31') = 1 -- not-on`],
      [is('name', 'sounds-like', 'x'), `sounds_like(name, 'x') = 1 -- sounds-like`]
    ])('calls a function that SQL does not have for %s', (condition, expected) => {
      expect(whereOf(sql(where(condition)))).toBe(`WHERE ${expected}: SQL has no such function`);
    });

    it('calls such a function for a comparison with a multi-select choice', () => {
      expect(whereOf(sql(where(is('interests', 'in', '1', '2'))))).toBe(
        'WHERE multiselect_in(interests, 1, 2) = 1 -- multiselect-in: multi-select choices have no counterpart in SQL');
    });

    /** A condition with this operator that has the values it takes, on a column it is offered for. */
    function conditionOf(definition: OperatorDefinition): string {
      const column = COLUMNS.find(candidate => candidate.attributeType === definition.types[0])
        ?? COLUMNS.find(candidate => candidate.attributeType === AttributeType.DATE_TIME)!;
      const value = column.attributeType === AttributeType.DATE_TIME && definition.operand === 'column' ? '2026-01-31'
        : definition.operand === 'day' ? '2026-01-31' : '2';
      const values = { 'none': [], 'one': [value], 'two': [value, value], 'many': [value, value] }[definition.values];
      return is(column.logicalName, definition.value, ...values);
    }

    it.each(CONDITION_OPERATORS.map(definition => [definition.value, definition] as const))(
      'never drops a condition with %s', (_, definition) => {
        const text = whereOf(sql(where(conditionOf(definition))));

        expect(text).toMatch(/^WHERE \S/);
        expect(text).not.toContain('unknown_');
      });

    it.each([
      [is('name', 'eq'), 'eq(name) = 1'],
      [is('name', 'null', 'x'), `[null](name, 'x') = 1`],
      ['<condition attribute="name"/>', 'unknown_condition() = 1'],
      ['<condition attribute="name" operator="like" valueof="description"/>', `[like](name, 'description') = 1`]
    ])('keeps the broken condition %s', (condition, expected) => {
      expect(sql(where(condition))).toContain(`WHERE ${expected}`);
    });
  });

  describe('dates', () => {
    it.each([
      ['2026-01-31', `'2026-01-31'`],
      ['2026-01-31T10:00', `'2026-01-31T10:00:00'`],
      ['2026-1-5 9:05', `'2026-01-05T09:05:00'`],
      ['2026-01-31T10:00z', `'2026-01-31T10:00:00Z'`],
      ['2026-01-31T10:00:00.1234567', `'2026-01-31T10:00:00.123'`],
      ['2026-01-31T10:00+02:00', `CAST('2026-01-31T10:00:00+02:00' AS datetimeoffset)`],
      ['2026-01-31T10:00:00-0530', `CAST('2026-01-31T10:00:00-05:30' AS datetimeoffset)`]
    ])('writes %s as SQL Server reads it', (value, expected) => {
      expect(whereOf(sql(where(is('createdon', 'gt', value))))).toBe(`WHERE createdon > ${expected}`);
    });

    it('does the same for the day of a date and time, and without the column types', () => {
      const condition = is('createdon', 'on', '2026-01-31T10:00');

      expect(sql(where(condition))).toContain(`CAST(createdon AS date) = CAST('2026-01-31T10:00:00' AS date)`);
      expect(sql(where(is('createdon', 'eq', '2026-01-31T10:00')), { ...CONTEXT, metadata: NO_METADATA }))
        .toContain(`createdon = '2026-01-31T10:00:00'`);
    });

    it('leaves such a text of a text column as it is', () => {
      expect(sql(where(is('name', 'eq', '2026-01-31T10:00')))).toContain(`name = '2026-01-31T10:00'`);
    });
  });

  describe('filters', () => {
    it('keeps the brackets of nested filters', () => {
      const xml = account(named + filtered(
        is('name', 'eq', 'a') + filtered(is('name', 'eq', 'b') + filtered(is('name', 'eq', 'c') + is('name', 'eq', 'd'))
          + is('name', 'eq', 'e'), 'or'), 'or'));

      expect(whereOf(sql(xml))).toBe(lines(
        'WHERE',
        `    name = 'a'`,
        `    OR name = 'b'`,
        `    OR name = 'e'`,
        '    OR (',
        `        name = 'c'`,
        `        AND name = 'd'`,
        '    )'
      ));
    });

    it('joins two filters with AND, and leaves out an empty one', () => {
      const xml = account(named + filtered(is('name', 'eq', 'a') + is('name', 'eq', 'b'), 'or')
        + filtered(is('statecode', 'eq', '0')) + '<filter/>');

      expect(whereOf(sql(xml))).toBe(lines(
        'WHERE',
        '    (',
        `        name = 'a'`,
        `        OR name = 'b'`,
        '    )',
        '    AND statecode = 0'
      ));
    });
  });

  describe('links', () => {
    it('joins an inner link and puts its filter into ON', () => {
      expect(sql(account(named + contact(filtered(is('statecode', 'eq', '0'), 'or'))))).toContain(lines(
        'INNER JOIN contact AS c',
        '    ON c.parentcustomerid = account.accountid',
        '    AND c.statecode = 0;'
      ));
    });

    it('keeps the joins flat: an inner link under an outer one leaves rows out, as on Dataverse', () => {
      const xml = account(named + contact(user(), 'outer'));

      expect(sql(xml)).toContain(lines(
        'LEFT OUTER JOIN contact AS c',
        '    ON c.parentcustomerid = account.accountid',
        'INNER JOIN systemuser AS u',
        '    ON u.systemuserid = c.ownerid;'
      ));
    });

    it('puts a link that only filters under an outer link into WHERE, as on Dataverse', () => {
      const xml = account(named + contact(user('', 'exists'), 'outer'));

      expect(sql(xml)).toContain(lines(
        'LEFT OUTER JOIN contact AS c',
        '    ON c.parentcustomerid = account.accountid',
        'WHERE',
        '    EXISTS (',
        '        SELECT 1',
        '        FROM systemuser AS u',
        '        WHERE u.systemuserid = c.ownerid',
        '    );'
      ));
    });

    it('keeps a link in the filter of an outer link in ON', () => {
      const xml = account(named + contact(filtered(user(filtered(is('name', 'eq', 'a')), 'any')), 'outer'));

      expect(sql(xml)).toContain(lines(
        'LEFT OUTER JOIN contact AS c',
        '    ON c.parentcustomerid = account.accountid',
        '    AND EXISTS (',
        '        SELECT 1',
        '        FROM systemuser AS u',
        '        WHERE',
        '            u.systemuserid = c.ownerid',
        `            AND u.name = 'a'`,
        '    );'
      ));
    });

    it('takes the first row of a matchfirstrowusingcrossapply link', () => {
      const xml = account(named + contact('<attribute name="fullname"/>' + filtered(is('statecode', 'eq', '0')),
        'matchfirstrowusingcrossapply'));

      expect(sql(xml)).toContain(lines(
        'CROSS APPLY (',
        '    SELECT TOP 1 * -- which of the rows is the first is not fixed',
        '    FROM contact AS c',
        '    WHERE',
        '        c.parentcustomerid = account.accountid',
        '        AND c.statecode = 0',
        ') AS c;'
      ));
    });

    const filtering = (type: string, content = filtered(is('statecode', 'eq', '0'))) =>
      whereOf(sql(account(named + filtered(contact(content, type)))));

    it.each([
      ['any', 'EXISTS ('],
      ['exists', 'EXISTS ('],
      ['not any', 'NOT EXISTS ('],
      ['not all', 'EXISTS ( -- not all: FetchXML means the same as any']
    ])('writes a %s link as a subquery', (type, start) => {
      expect(filtering(type)).toBe(lines(
        'WHERE',
        `    ${start}`,
        '        SELECT 1',
        '        FROM contact AS c',
        '        WHERE',
        '            c.parentcustomerid = account.accountid',
        '            AND c.statecode = 0',
        '    )'
      ));
    });

    it('writes an all link as rows that exist and none that meets the filters', () => {
      expect(filtering('all')).toBe(lines(
        'WHERE',
        '    EXISTS ( -- all: there are linked rows,',
        '        SELECT 1',
        '        FROM contact AS c',
        '        WHERE c.parentcustomerid = account.accountid',
        '    )',
        '    AND NOT EXISTS ( -- and none of them meets the filters',
        '        SELECT 1',
        '        FROM contact AS c',
        '        WHERE',
        '            c.parentcustomerid = account.accountid',
        '            AND c.statecode = 0',
        '    )'
      ));
    });

    it('writes an in link with the column of To', () => {
      expect(sql(account(named + contact(filtered(is('statecode', 'eq', '0')), 'in')))).toContain(lines(
        'WHERE',
        '    account.accountid IN (',
        '        SELECT c.parentcustomerid',
        '        FROM contact AS c',
        '        WHERE c.statecode = 0',
        '    );'
      ));
    });

    it('nests the links of a subquery in it', () => {
      const xml = account(named + contact(user() + filtered(user(filtered(is('name', 'eq', 'a')), 'not any', 'm')), 'any'));

      expect(sql(xml)).toContain(lines(
        'WHERE',
        '    EXISTS (',
        '        SELECT 1',
        '        FROM contact AS c',
        '        INNER JOIN systemuser AS u',
        '            ON u.systemuserid = c.ownerid',
        '        WHERE',
        '            c.parentcustomerid = account.accountid',
        '            AND NOT EXISTS (',
        '                SELECT 1',
        '                FROM systemuser AS m',
        '                WHERE',
        '                    m.systemuserid = c.ownerid',
        `                    AND m.name = 'a'`,
        '            )',
        '    );'
      ));
    });

    it('gives every table of the query a name of its own', () => {
      const xml = account(named
        + '<link-entity name="account" from="accountid" to="parentaccountid"/>'
        + '<link-entity name="account" from="accountid" to="parentaccountid"/>');

      const text = sql(xml);
      expect(text).toContain('INNER JOIN account AS account_2\n    ON account_2.accountid = account.parentaccountid');
      expect(text).toContain('INNER JOIN account AS account_3\n    ON account_3.accountid = account.parentaccountid');
    });

    it('takes the alias of the main table', () => {
      expect(sql('<fetch><entity name="account" alias="a"><attribute name="name"/>' + contact() + '</entity></fetch>'))
        .toContain('FROM account AS a\nINNER JOIN contact AS c\n    ON c.parentcustomerid = a.accountid;');
    });

    it('names a link in a condition, an order and a comparison of columns', () => {
      const xml = account(named + filtered('<condition entityname="c" attribute="name" operator="null"/>'
        + '<condition attribute="name" operator="eq" valueof="c.name"/>') + '<order entityname="c" attribute="createdon"/>'
        + contact('', 'outer'));

      const text = sql(xml);
      expect(text).toContain('    c.name IS NULL\n    AND account.name = c.name');
      expect(text).toContain('ORDER BY\n    c.createdon;');
    });

    it('takes the alias of a link of the subquery that entityname names in a comparison of columns', () => {
      // The link "account" is renamed in SQL, so the main table cannot be taken for it
      const links = user() + user('', 'inner', 'account');
      const xml = account(named + filtered('<condition entityname="u" attribute="fullname" operator="eq" valueof="account.fullname"/>')
        + contact(links, 'matchfirstrowusingcrossapply'));

      expect(sql(xml)).toContain('u.fullname = account_2.fullname');
    });

    it('compares with a column of the table that entityname names, when valueof has no alias (PER-417)', () => {
      const comparison = (link: string) => filtered(
        `<condition entityname="${link}" attribute="fullname" operator="eq" valueof="internalemailaddress"/>`);

      expect(sql(account(named + comparison('u') + user()))).toContain('u.fullname = u.internalemailaddress');
      expect(sql(account(named + comparison('u') + contact(user(), 'matchfirstrowusingcrossapply'))))
        .toContain('u.fullname = u.internalemailaddress');
      expect(sql(account(named + comparison('c') + contact('', 'matchfirstrowusingcrossapply'))))
        .toContain('c.fullname = c.internalemailaddress');
    });

    it('compares with a column of the table of the condition without entityname (PER-417)', () => {
      const comparison = '<condition attribute="fullname" operator="eq" valueof="internalemailaddress"/>';

      expect(sql(account(named + filtered(comparison) + user()))).toContain('account.fullname = account.internalemailaddress');
      expect(sql(account(named + user(filtered(comparison))))).toContain('u.fullname = u.internalemailaddress');
    });

    it('writes a comparison with a column of a matchfirstrowusingcrossapply link by its alias', () => {
      const xml = account(named + filtered('<condition attribute="name" operator="eq" valueof="c.fullname"/>')
        + contact('', 'matchfirstrowusingcrossapply'));

      expect(sql(xml)).toContain('account.name = c.fullname');
    });

    it('says that a condition names a link that only filters', () => {
      const xml = account(named + filtered('<condition entityname="c" attribute="name" operator="null"/>') + contact('', 'exists'));

      expect(sql(xml)).toContain(
        `[null]('c', 'name') = 1 -- null: the link "c" only filters, so SQL cannot name its columns here`);
    });

    it('says that an order cannot name a link that is inside one that only filters', () => {
      const xml = account(named + '<order entityname="u" attribute="name"/>' + contact(user(), 'exists'));

      expect(sql(xml)).toContain(`No link-entity with alias or name 'u'.`);
    });

    it('says that a link which only filters returns no columns', () => {
      expect(sql(account(named + contact('<attribute name="fullname"/>', 'exists'))))
        .toContain('-- The link to contact only filters: its columns and orders are not in this SQL.');
    });
  });

  describe('aggregates', () => {
    const aggregate = (content: string) => sql(account(content, ' aggregate="true"'));

    it('writes the functions', () => {
      const text = aggregate('<attribute name="name" alias="a" aggregate="countcolumn"/>'
        + '<attribute name="name" alias="b" aggregate="countcolumn" distinct="true"/>'
        + '<attribute name="revenue" alias="c" aggregate="avg"/><attribute name="revenue" alias="d" aggregate="min"/>'
        + '<attribute name="revenue" alias="e" aggregate="max"/><attribute name="revenue" alias="f" aggregate="median"/>');

      expect(text).toContain(lines(
        'SELECT',
        '    COUNT(name) AS a,',
        '    COUNT(DISTINCT name) AS b,',
        '    AVG(revenue) AS c,',
        '    MIN(revenue) AS d,',
        '    MAX(revenue) AS e,',
        '    median(revenue) AS f -- median: SQL has no such function',
        'FROM account;'
      ));
    });

    it('groups by columns of the entity and of a link', () => {
      const text = aggregate('<attribute name="statecode" alias="s" groupby="true"/>'
        + '<attribute name="accountid" alias="n" aggregate="count"/><order alias="n" descending="true"/>'
        + contact('<attribute name="name" alias="who" groupby="true"/>', 'outer'));

      expect(text).toContain(lines(
        'SELECT',
        '    account.statecode AS s,',
        '    COUNT(*) AS n,',
        '    c.name AS who'
      ));
      expect(text).toContain(lines('GROUP BY', '    account.statecode,', '    c.name', 'ORDER BY', '    n DESC;'));
    });

    it.each([
      ['day', 'DAY(createdon) AS d'],
      ['week', 'DATEPART(week, createdon) AS d'],
      ['month', 'MONTH(createdon) AS d'],
      ['year', 'YEAR(createdon) AS d']
    ])('groups dates by %s, in UTC when the query says so', (grouping, expected) => {
      expect(aggregate(`<attribute name="createdon" alias="d" groupby="true" dategrouping="${grouping}" usertimezone="false"/>`))
        .toContain(`SELECT\n    ${expected}\n`);
    });

    it.each([
      ['quarter', 'fiscal_quarter'], ['fiscal-period', 'fiscal_period'], ['fiscal-year', 'fiscal_year']
    ])('calls a function that SQL does not have for %s', (grouping, name) => {
      expect(aggregate(`<attribute name="createdon" alias="d" groupby="true" dategrouping="${grouping}"/>`))
        .toContain(`${name}(createdon) AS d -- ${grouping} of the fiscal year: SQL has no such function, grouped in your time zone`);
    });

    it('sorts a grouped choice by its name', () => {
      expect(aggregate('<attribute name="industrycode" alias="i" groupby="true"/><order alias="i"/>'))
        .toContain('ORDER BY\n    MIN(industrycodename) -- i is sorted by its name\n;');
    });
  });

  describe('sorting and pages', () => {
    const ordered = (column: string, fetch = '') => sql(account(named + `<order attribute="${column}"/>`, fetch));

    it.each([
      ['industrycode', 'industrycodename'], ['statecode', 'statecodename'], ['statuscode', 'statuscodename'],
      ['donotemail', 'donotemailname'], ['parentaccountid', 'parentaccountidname'], ['ownerid', 'owneridname'],
      ['customerid', 'customeridname'], ['revenue', 'revenue'], ['createdon', 'createdon']
    ])('sorts %s by %s', (column, sorted) => {
      expect(ordered(column)).toContain(`ORDER BY\n    ${sorted};`);
    });

    it('sorts choices by their values with useraworderby, and lookups still by their names', () => {
      expect(ordered('industrycode', ' useraworderby="true"')).toContain('ORDER BY\n    industrycode;');
      expect(ordered('ownerid', ' useraworderby="true"')).toContain('ORDER BY\n    owneridname;');
    });

    it('sorts by the orders of the entity, then by those of the links', () => {
      const xml = account(contact('<order attribute="name"/>') + named + '<order attribute="name" descending="true"/>');

      expect(sql(xml)).toContain('ORDER BY\n    account.name DESC,\n    c.name;');
    });

    it('adds the order by the primary key to top and to pages', () => {
      expect(sql(account(named, ' top="3"'))).toContain(lines(
        'SELECT TOP 3',
        '    name',
        'FROM account',
        'ORDER BY',
        '    accountid -- FetchXML sorts by the primary key when there is no order',
        ';'
      ));
      expect(sql(account(named, ' count="50" page="3"'))).toContain(lines(
        'ORDER BY',
        '    accountid -- FetchXML sorts by the primary key when there is no order',
        'OFFSET 100 ROWS FETCH NEXT 50 ROWS ONLY;'
      ));
      expect(sql(account(named))).not.toContain('ORDER BY');
    });

    it('pages by 5,000 rows without a count', () => {
      expect(sql(account(named + '<order attribute="name"/>', ' page="2"')))
        .toContain('ORDER BY\n    name\nOFFSET 5000 ROWS FETCH NEXT 5000 ROWS ONLY;');
    });

    it('has an ORDER BY for the pages of a distinct and of an aggregate query', () => {
      const first = 'ORDER BY\n    1 -- approximate: FetchXML has no order here, so the rows of a page are not fixed\n';

      expect(sql(account(named, ' distinct="true" count="5"'))).toContain(`${first}OFFSET 0 ROWS`);
      expect(sql(account('<attribute name="name" alias="n" groupby="true"/>', ' aggregate="true" count="5"'))).toContain(first);
    });

    it('writes a column of ORDER BY once', () => {
      const xml = account(named + '<order attribute="name"/><order attribute="createdon"/><order attribute="name" descending="true"/>');

      expect(sql(xml)).toContain('ORDER BY\n    name,\n    createdon;');
    });

    it('sorts by the column, not by an alias with its name', () => {
      const xml = account('<attribute name="name" alias="createdon"/><order attribute="createdon"/>');

      expect(sql(xml)).toBe(lines('SELECT', '    name AS createdon', 'FROM account', 'ORDER BY', '    account.createdon;'));
    });

    it('adds the order by the primary key when the only order is in a link that only filters', () => {
      const xml = account(named + contact('<order attribute="name"/>', 'exists'), ' top="3"');

      expect(sql(xml)).toContain('account.accountid -- FetchXML sorts by the primary key when there is no order');
    });

    it('writes TOP alone when the query has paging too', () => {
      const text = sql(account(named, ' top="3" count="5"'));

      expect(text).toContain('SELECT TOP 3');
      expect(text).not.toContain('OFFSET');
      expect(text).toContain('-- FetchXML does not take top together with paging, so only TOP is written.');
    });
  });

  describe('distinct', () => {
    const distinct = (content: string) => sql(account(content, ' distinct="true"'));
    const ONLY = ' -- selected for ORDER BY only: FetchXML does not return it';

    it.each([
      ['sorted by a grouped choice', '<attribute name="industrycode" alias="i" groupby="true"/><order alias="i"/>'],
      ['with a function and no grouping', '<attribute name="revenue" alias="s" aggregate="sum"/>']
    ])('writes no DISTINCT in an aggregate query %s', (_, content) => {
      const text = sql(account(content, ' aggregate="true" distinct="true"'));

      expect(text).toContain('SELECT\n');
      expect(text).not.toContain('DISTINCT');
    });

    it('selects the column of an order too, which FetchXML counts into the distinct rows', () => {
      const text = distinct(named + '<order attribute="createdon"/>' + contact('<order attribute="description"/>'));

      expect(text).toContain(lines(
        'SELECT DISTINCT',
        '    account.name,',
        `    account.createdon,${ONLY}`,
        `    c.description${ONLY}`,
        'FROM account'
      ));
      expect(text).toContain('ORDER BY\n    account.createdon,\n    c.description;');
    });

    it('selects the name a choice is sorted by', () => {
      expect(distinct('<attribute name="industrycode"/><order attribute="industrycode"/>')).toBe(lines(
        'SELECT DISTINCT',
        '    industrycode,',
        `    industrycodename${ONLY}`,
        'FROM account',
        'ORDER BY',
        '    industrycodename;'
      ));
    });

    it('selects a choice and its name for an order by a choice that is not selected', () => {
      expect(distinct(named + '<order attribute="ownerid"/>')).toContain(lines(
        'SELECT DISTINCT',
        '    name,',
        `    ownerid,${ONLY}`,
        `    owneridname${ONLY}`,
        'FROM account',
        'ORDER BY',
        '    owneridname;'
      ));
    });

    it.each([
      ['under an alias', '<attribute name="name" alias="title"/><order attribute="name"/>'],
      ['with all attributes', '<all-attributes/><order attribute="industrycode"/>'],
      ['without attributes', '<order attribute="createdon"/>']
    ])('adds nothing for a column that is selected %s', (_, content) => {
      expect(distinct(content)).not.toContain(ONLY);
    });

    it('adds nothing without distinct', () => {
      expect(sql(account(named + '<order attribute="createdon"/>'))).not.toContain('createdon,');
    });
  });

  describe('what SQL cannot say', () => {
    it.each([
      [' datasource="retained"', 'Not in this SQL: datasource="retained" of Fetch: the query reads another data source.'],
      [' returntotalrecordcount="true"', 'Not in this SQL: returntotalrecordcount="true" of Fetch: '
        + 'FetchXML also returns the total number of rows.'],
      [' paging-cookie="abc"', 'Not in this SQL: paging-cookie="abc" of Fetch: '],
      [' aggregatelimit="10"', 'Not in this SQL: aggregatelimit="10" of Fetch: '],
      [' utc-offset="60"', 'Not in this SQL: utc-offset="60" of Fetch.']
    ])('names %s', (attribute, expected) => {
      expect(sql(account(named, attribute))).toContain(`-- ${expected}`);
    });

    it.each([
      [account('<attribute name="name" rowaggregate="CountChildren"/>'), 'rowaggregate="CountChildren" of Attribute name.'],
      [account('<attribute name="name" distinct="true"/>'), `Attribute name: 'distinct' on this column is not in this SQL.`],
      [account(named + `<filter isquickfindfields="true">${is('name', 'eq', 'a')}</filter>`),
        'isquickfindfields="true" of Filter: Dataverse treats the filter as a quick find.'],
      [account(`<attribute name="name"/><filter hint="loop">${is('name', 'eq', 'a')}</filter>`), 'hint="loop" of Filter.'],
      [account(`<attribute name="name"/><filter type="xor">${is('name', 'eq', 'a')}</filter>`), `The filter type 'xor' is not known`],
      [account('<attribute name="name" sparkle="yes"/>'), 'sparkle="yes"'],
      [account(named + contact('', 'sideways')), 'The link type "sideways" is not known']
    ])('names what %s leaves', (xml, expected) => {
      expect(sql(xml)).toContain(expected);
    });

    it('says nothing about a hint of union and about the other harmless attributes', () => {
      const xml = account(`<attribute name="name" addedby="x"/><filter hint="union">${is('name', 'eq', 'a')}</filter>`,
        ' no-lock="true" latematerialize="true" options="x" version="1.0" output-format="xml-platform" mapping="logical"');

      expect(sql(xml)).not.toContain('--');
    });

    it('keeps a value with line breaks inside its comment and its quotes', () => {
      const xml = account('<attribute name="name" sparkle="a&#10;DROP TABLE x&#13;&#x2028;b"/>'
        + filtered(is('name', 'eq', 'c&#10;d')), ' datasource="e&#10;f"');

      const text = sql(xml);
      expect(text).toContain('sparkle="a DROP TABLE x b"');
      expect(text).toContain('datasource="e f"');
      expect(text).toContain(`name = 'c\nd'`);
    });

    it('brackets the names SQL would not read', () => {
      const xml = '<fetch><entity name="order"><attribute name="name" alias="from"/><attribute name="a b]" alias="1st"/>'
        + '</entity></fetch>';

      expect(sql(xml)).toContain('SELECT\n    name AS [from],\n    [a b]]] AS [1st]\nFROM [order];');
    });

    it('brackets every reserved word', () => {
      const xml = account(RESERVED_WORDS.map(word => `<attribute name="${word}" alias="${word}"/>`).join(''));

      const text = sql(xml);
      for (const word of RESERVED_WORDS) {
        expect(text).toContain(`[${word}] AS [${word}]`);
      }
    });
  });

  describe('without an environment', () => {
    const xml = account(named + filtered(is('revenue', 'gt', '5') + is('name', 'eq', 'a')) + '<order attribute="revenue"/>');
    const expected = lines(
      '-- The column types are not known here, so these values are quoted.',
      '',
      'SELECT',
      '    name',
      'FROM account',
      'WHERE',
      `    revenue > '5'`,
      `    AND name = 'a'`,
      'ORDER BY',
      '    revenue -- FetchXML sorts a choice, a yes/no or a lookup by its name',
      ';'
    );

    it('quotes the values whose type it does not know', () => {
      expect(sql(xml, { ...CONTEXT, metadata: NO_METADATA, environmentUrl: null })).toBe(expected);
    });

    it('does the same when the lists failed to load', () => {
      expect(sql(xml, withLookups({ state: 'failed', message: 'Could not check: nope' }))).toBe(expected);
    });

    it('assumes the primary key, and says so', () => {
      const text = sql(account(named, ' top="1"'), { ...CONTEXT, metadata: NO_METADATA });

      expect(text).toContain('-- The primary key of account is not known here: accountid is assumed.');
      expect(text).toContain('ORDER BY\n    accountid');
    });

    it.each(['missing', 'loading'] as const)('waits for a list that is %s', state => {
      const result = convert(xml, withLookups({ state }));

      expect(result.kind).toBe('needs');
    });

    it('asks for no list when no value depends on one', () => {
      const metadata: Metadata = { ...METADATA, entities: () => ({ state: 'missing' }), columns: () => ({ state: 'missing' }) };

      expect(convert(where(is('name', 'like', 'a') + is('name', 'null')), { ...CONTEXT, metadata }).kind).toBe('code');
    });
  });

  it('tells over the code that the SQL is for reading', () => {
    expect(SQL_FORMAT.notices!([], CONTEXT)).toEqual([
      { severity: 'info', text: 'This SQL is for reading. It may not run on the Dataverse SQL endpoint as it is.' }
    ]);
  });
});
