import { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import { xml } from '@codemirror/lang-xml';
import { EditorState } from '@codemirror/state';
import { AttributeData } from '../models/constants/attribute-data';
import { LinkTypeOptions } from '../models/constants/ui/link-type-options';
import { FILTER_TYPES } from '../services/attribute-services/validators/attributes/filter-type-validator.service';
import { attributeValueCompletion, attributeValues } from './attribute-value-completion';
import { fetchXmlElementSpecs } from './code-editor.component';

/** `|` marks the cursor. */
function completeAt(textWithCursor: string): { state: EditorState; result: CompletionResult | null } {
  const pos = textWithCursor.indexOf('|');
  const doc = textWithCursor.replace('|', '');
  const state = EditorState.create({ doc, extensions: [xml({ elements: fetchXmlElementSpecs() })] });
  return { state, result: attributeValueCompletion(new CompletionContext(state, pos, true)) as CompletionResult | null };
}

function labels(textWithCursor: string): string[] {
  return completeAt(textWithCursor).result?.options.map(option => option.label) ?? [];
}

/** The text after the user picks `label` from the list. */
function pick(textWithCursor: string, label: string): string {
  const { state, result } = completeAt(textWithCursor);
  const option = result.options.find(candidate => candidate.label === label) as Completion;
  expect(option).toBeDefined();
  const insert = option.apply as string;
  return state.sliceDoc(0, result.from) + insert + state.sliceDoc(result.to ?? result.from);
}

describe('attribute value completion', () => {
  describe('where it offers values', () => {
    it('after the equals sign, before any quote', () => {
      expect(pick('<condition operator=|', 'eq')).toBe('<condition operator="eq"');
      expect(pick('<condition operator=| />', 'eq')).toBe('<condition operator="eq" />');
    });

    it('in empty quotes, with either quote type', () => {
      expect(pick('<condition operator="|" attribute="x"/>', 'eq')).toBe('<condition operator="eq" attribute="x"/>');
      expect(pick(`<condition operator='|' attribute='x'/>`, 'eq')).toBe(`<condition operator='eq' attribute='x'/>`);
    });

    it('in a tag that is not closed yet', () => {
      expect(pick('<fetch><entity name="a"><filter><condition operator="|', 'not-null'))
        .toBe('<fetch><entity name="a"><filter><condition operator="not-null"');
      expect(pick('<condition operator="|"', 'eq')).toBe('<condition operator="eq"');
    });

    it('in a value that is not quoted yet, from the letters typed so far', () => {
      expect(pick('<condition operator=n| attribute="x"/>', 'null')).toBe('<condition operator="null" attribute="x"/>');
    });
  });

  describe('replacing a value that is already there', () => {
    it('in the middle of the value', () => {
      expect(pick('<condition operator="n|ot-null" attribute="x"/>', 'ne')).toBe('<condition operator="ne" attribute="x"/>');
    });

    it('at the start of the value', () => {
      expect(pick('<condition operator="|eq" attribute="x"/>', 'ne')).toBe('<condition operator="ne" attribute="x"/>');
    });

    it('at the end of the value', () => {
      expect(pick('<condition operator="eq|" attribute="x"/>', 'ne')).toBe('<condition operator="ne" attribute="x"/>');
    });

    it('between the equals sign and the opening quote', () => {
      expect(pick('<condition operator=|"eq" attribute="x"/>', 'ne')).toBe('<condition operator="ne" attribute="x"/>');
    });

    it('keeps single quotes and does not double a quote', () => {
      expect(pick(`<condition operator='n|ot-null' attribute='x'/>`, 'ne')).toBe(`<condition operator='ne' attribute='x'/>`);
      expect(pick(`<condition operator="eq|"`, 'ne')).toBe(`<condition operator="ne"`);
    });

    it('closes an unclosed quote and replaces the word under the cursor', () => {
      expect(pick('<condition operator="n|ot-null', 'ne')).toBe('<condition operator="ne"');
    });

    it('does not take over the text under an unclosed quote', () => {
      expect(pick('<condition operator="e|q\n  <attribute name="x"/>', 'ne')).toBe('<condition operator="ne"\n  <attribute name="x"/>');
    });

    it('leaves the other attributes as they are', () => {
      expect(pick('<link-entity name="c" link-type="|inner" alias="x">', 'outer')).toBe('<link-entity name="c" link-type="outer" alias="x">');
    });
  });

  describe('narrowing the list', () => {
    it('by the text before the cursor, the values that start with it first', () => {
      const typed = labels('<condition operator="not|"');
      expect(typed[0]).toBe('not-begin-with');
      expect(typed).toContain('not-null');
      expect(typed).not.toContain('eq');
    });

    it('by a part of a value, after the values that start with the text', () => {
      const typed = labels('<condition operator="user|"');
      expect(typed).toContain('eq-userid');
      expect(typed).not.toContain('eq');
    });

    it('by the text before the cursor in a value that is already there', () => {
      const offered = labels('<condition operator="n|ot-null"');
      expect(offered).toContain('ne');
      expect(offered).not.toContain('eq');
    });

    it('not at all when the text is a whole value, so the value can be replaced', () => {
      const offered = labels('<condition operator="not-null|"');
      expect(offered.length).toBe(AttributeData.ConditionOperators.length);
      expect(offered[0]).toBe('not-null');
      expect(offered).toContain('eq');
    });

    it('ignores the case of what was typed', () => {
      expect(labels('<filter type="A|"')).toEqual(['and']);
    });
  });

  describe('where it stays quiet', () => {
    it('after the closing quote and in the tag name', () => {
      expect(completeAt('<condition operator="eq"| attribute="x"/>').result).toBeNull();
      expect(completeAt('<cond|ition operator="eq"/>').result).toBeNull();
    });

    it('in an attribute name', () => {
      expect(completeAt('<condition oper|ator="eq"/>').result).toBeNull();
    });

    it('for an attribute without a list', () => {
      expect(labels('<entity name="|"')).toEqual([]);
      expect(labels('<attribute alias="|"')).toEqual([]);
      expect(labels('<condition value="|"')).toEqual([]);
      expect(labels('<condition attribute="|"')).toEqual([]);
      expect(labels('<fetch top="|"')).toEqual([]);
    });

    it('for an attribute FetchXML does not allow on the element', () => {
      expect(labels('<entity operator="|"')).toEqual([]);
    });

    it('for an unknown element', () => {
      expect(labels('<foo operator="|"')).toEqual([]);
    });
  });

  describe('lists', () => {
    it('condition operator: every operator', () => {
      expect(labels('<condition operator="|"')).toEqual(AttributeData.ConditionOperators);
    });

    it('link-entity link-type', () => {
      expect(labels('<link-entity link-type="|"')).toEqual(LinkTypeOptions);
    });

    it('filter type: and, or', () => {
      expect(labels('<filter type="|"')).toEqual(FILTER_TYPES);
      expect(FILTER_TYPES).toEqual(['and', 'or']);
    });

    it('attribute aggregate: the functions', () => {
      expect(labels('<attribute aggregate="|"')).toEqual(AttributeData.AggregateFuncNames);
    });

    it('attribute dategrouping', () => {
      expect(labels('<attribute dategrouping="|"')).toEqual(AttributeData.DateGroupingNames);
    });

    it('fetch aggregate is a flag, not a function', () => {
      expect(labels('<fetch aggregate="|"')).toEqual(['true', 'false']);
      expect(labels('<attribute aggregate="|"')).not.toContain('true');
    });

    it('boolean attributes with a boolean validator', () => {
      const flags: [string, string][] = [
        ['attribute', 'groupby'], ['attribute', 'distinct'], ['attribute', 'usertimezone'],
        ['link-entity', 'intersect'], ['link-entity', 'visible'],
        ['filter', 'isquickfindfields'], ['filter', 'overridequickfindrecordlimitenabled'],
        ['filter', 'overridequickfindrecordlimitdisabled'],
        ['order', 'descending']
      ];
      for (const [tag, attribute] of flags) {
        expect(attributeValues(tag, attribute)).withContext(`${tag} ${attribute}`).toEqual(['true', 'false']);
      }
    });

    it('boolean flags of fetch that have no boolean validator', () => {
      for (const attribute of ['returntotalrecordcount', 'aggregate', 'distinct', 'latematerialize', 'useraworderby']) {
        expect(attributeValues('fetch', attribute)).withContext(attribute).toEqual(['true', 'false']);
      }
    });

    it('the same attribute name has its own list on each element', () => {
      expect(attributeValues('fetch', 'distinct')).toEqual(['true', 'false']);
      expect(attributeValues('entity', 'distinct')).toBeUndefined();
      expect(attributeValues('attribute', 'aggregate')).toEqual(AttributeData.AggregateFuncNames);
      expect(attributeValues('condition', 'aggregate')).toBeUndefined();
    });
  });
});
