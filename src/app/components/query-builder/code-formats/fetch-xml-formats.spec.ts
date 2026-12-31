import { render } from '../core/render';
import { SingleCodeFormat, isSectioned } from './code-format';
import { CODE_FORMATS, codeFormatOf } from './code-formats';
import { CONTEXT, codeText, treeOf } from './code-format-testing';
import { CMD_LINE_LIMIT, FETCH_EXPRESSION_FORMAT, JAVASCRIPT_FORMAT, PAC_FORMAT } from './fetch-xml-formats';
import { runningTree } from './running-query';

/** Every character that a string literal of one of the formats could change. */
const AWKWARD = 'a"b\'c`d\\e${f}g%PATH%h$i!j&lt;k&amp;l&#10;m&#13;n&#9;o \u2018\u201c\u2028 Привіт';

const QUERY = '<fetch top="10"><entity name="account"><attribute name="name"/>'
  + `<filter><condition attribute="name" operator="eq" value="${AWKWARD.replace(/"/g, '&quot;')}"/>`
  + '<condition attribute="statecode" operator="in"><value>0</value><value uiname="O\'Brien &quot;x&quot;">1</value></condition></filter>'
  + '</entity></fetch>';

/** The FetchXML of the query as the editor writes it, to compare what a format says with. */
const canonical = (xml: string): string => render(runningTree(treeOf(xml))).text;

const convert = (format: typeof PAC_FORMAT, xml: string): string => codeText(format.convert(treeOf(xml), CONTEXT));

/** What the C# compiler reads from the verbatim string. */
const fromCSharp = (code: string): string => /@"((?:[^"]|"")*)"/.exec(code)![1].replace(/""/g, '"');

/** What JavaScript reads from the template literal. */
const fromJavaScript = (code: string): string => new Function(`${code}\nreturn fetchXml;`)() as string;

const fromCommand = (code: string): string => /--xml "(.*)"$/.exec(code)![1];

describe('the code formats that carry FetchXML', () => {
  it.each([
    ['C# FetchExpression', FETCH_EXPRESSION_FORMAT, fromCSharp],
    ['JavaScript', JAVASCRIPT_FORMAT, fromJavaScript],
    ['Power Platform CLI', PAC_FORMAT, fromCommand]
  ])('%s gives back the query it was made of', (_, format, read) => {
    expect(canonical(read(convert(format, QUERY)))).toBe(canonical(QUERY));
  });

  it('writes the C# call around a verbatim string with single quoted attributes', () => {
    expect(convert(FETCH_EXPRESSION_FORMAT, '<fetch><entity name="account"><attribute name="name"/></entity></fetch>')).toBe([
      'var fetchXml = @"<fetch>',
      '  <entity name=\'account\'>',
      '    <attribute name=\'name\' />',
      '  </entity>',
      '</fetch>";',
      '',
      'var result = service.RetrieveMultiple(new FetchExpression(fetchXml));'
    ].join('\n'));
  });

  it('writes only the constant in JavaScript', () => {
    expect(convert(JAVASCRIPT_FORMAT, '<fetch><entity name="account"/></fetch>'))
      .toBe('const fetchXml = `<fetch>\n  <entity name="account" />\n</fetch>`;');
  });

  it('writes the command in one line with nothing a shell would read inside the quotes', () => {
    const command = convert(PAC_FORMAT, QUERY);

    expect(command.startsWith('pac env fetch --environment https://org.example.com --xml "')).toBe(true);
    expect(command).not.toContain('\n');
    expect(fromCommand(convert(PAC_FORMAT, '<fetch><entity name="account"><filter><condition attribute="name" operator="in">'
      + '<value>a\tb</value></condition></filter></entity></fetch>'))).toContain('<value>a&#9;b</value>');
    expect(fromCommand(command)).not.toMatch(/["%$`!\\\u0085\u2018-\u201f\u2028\u2029\r\n\t]/);
  });

  it('leaves the environment out without one, and says so', () => {
    const context = { ...CONTEXT, environmentUrl: null };
    const result = PAC_FORMAT.convert(treeOf('<fetch><entity name="account"/></fetch>'), context);
    const parts = result.kind === 'code' ? result.parts : [];

    expect(codeText(result)).toBe('pac env fetch --xml "<fetch><entity name=\'account\' /></fetch>"');
    expect(parts[0].wrap).toBe(true);
    expect(PAC_FORMAT.notices!(parts, context).map(notice => notice.severity)).toEqual(['info']);
  });

  it('warns about a command that is too long for cmd', () => {
    const notices = (length: number) => PAC_FORMAT.notices!([{ text: 'x'.repeat(length), wrap: true }], CONTEXT);

    expect(notices(CMD_LINE_LIMIT)).toEqual([]);
    expect(notices(CMD_LINE_LIMIT + 1).map(notice => notice.severity)).toEqual(['warning']);
  });

  const single = CODE_FORMATS.filter((format): format is SingleCodeFormat => !isSectioned(format));

  it.each(single.map(format => [format.label, format] as const))(
    '%s leaves out turned-off nodes and comments', (_, format) => {
      const xml = '<fetch><entity name="account"><!-- a secret note --><attribute name="name"/>'
        + '<!--<attribute name="revenue"/>--><!--<filter><condition attribute="statecode" operator="eq" value="1"/></filter>-->'
        + '</entity></fetch>';
      const code = codeText(format.convert(treeOf(xml), CONTEXT));

      expect(code).toContain('name');
      expect(code).not.toMatch(/secret|revenue|statecode/);
    });

  it('takes the first format for a name it does not know', () => {
    expect(codeFormatOf('cobol')).toBe(FETCH_EXPRESSION_FORMAT);
    expect(codeFormatOf('pac')).toBe(PAC_FORMAT);
  });
});
