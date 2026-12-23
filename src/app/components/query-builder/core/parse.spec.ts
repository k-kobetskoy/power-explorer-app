import { xml } from '@codemirror/lang-xml';
import { EditorState } from '@codemirror/state';
import { IdSource } from './model-node';
import { parse, parseState } from './parse';

const ids = (): IdSource => {
  let last = 0;
  return () => `new-${++last}`;
};

describe('parse', () => {
  it('reads the editor state it is given', () => {
    const text = '<fetch><entity name="account"><attribute name="name" /></entity></fetch>';
    const state = EditorState.create({ doc: text, extensions: [xml()] });

    expect(parseState(state, { newId: ids() })).toEqual(parse(text, { newId: ids() }));
  });

  describe('a text it refuses', () => {
    const NOTHING = 'There is no FetchXML to parse.';
    /** The text, the reasons as Parse shows them, and where the first reason points to. */
    const refused: [string, string[], number?][] = [
      ['', [NOTHING]],
      [' \n ', [NOTHING]],
      ['<!-- only a comment -->', [NOTHING]],
      ['<fetch>', ['Line 1: <fetch> is not closed.'], 0],
      ['<fetch><entity name="account"></fetch>', ['Line 1: <entity> is not closed.'], 7],
      ['<fetch><entity name="account /></fetch>', ['Line 1: attribute name on <entity> has a missing quote.'], 20],
      ['<query />', ['Line 1: unknown tag <query>.'], 1],
      ['<entity name="account" />', ['Line 1: the root element must be <fetch>, not <entity>.'], 1],
      ['<fetch><entity name="account"><value /></entity></fetch>', ['Line 1: <value> is not allowed inside <entity>.'], 31],
      ['<fetch><entity name="a" /><entity name="b" /></fetch>', ['Line 1: only one <entity> is allowed inside <fetch>.'], 27],
      ['<fetch top="1" top="2" />', ['Line 1: duplicate attribute top on <fetch>.'], 15],
      ['<fetch colour="red" />', ['Line 1: unknown attribute colour on <fetch>.'], 7],
      ['text <fetch />', ['Line 1: text outside the root element.'], 0],
      ['<fetch /><fetch />', ['Line 1: only one root element is allowed.'], 9],
      ['<fetch><entity name="&nbsp;" /></fetch>', ['Line 1: unknown entity &nbsp;.'], 21]
    ];

    for (const [text, reasons, position] of refused) {
      it(`says why for ${JSON.stringify(text)}`, () => {
        const result = parse(text, { newId: ids() });
        const state = EditorState.create({ doc: text });
        const errors = 'errors' in result ? result.errors : [];

        expect(errors.map(error => error.global ? error.message : `Line ${state.doc.lineAt(error.from).number}: ${error.message}`))
          .toEqual(reasons);
        expect(errors.find(error => !error.global)?.from).toBe(position);
      });
    }
  });
});
