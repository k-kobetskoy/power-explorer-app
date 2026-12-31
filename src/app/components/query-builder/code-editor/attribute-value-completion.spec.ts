import { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import { NEVER, Observable, Subject, of } from 'rxjs';
import { xml } from '@codemirror/lang-xml';
import { EditorState } from '@codemirror/state';
import { AttributeData } from '../models/constants/attribute-data';
import { LinkTypeOptions } from '../models/constants/ui/link-type-options';
import { FILTER_TYPES } from '../models/constants/ui/filter-static-data';
import { MetadataNames, NameSuggestion, attributeValueCompletion, attributeValues, createAttributeValueCompletion } from './attribute-value-completion';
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
  const option = result!.options.find(candidate => candidate.label === label) as Completion;
  expect(option).toBeDefined();
  const insert = option.apply as string;
  return state.sliceDoc(0, result!.from) + insert + state.sliceDoc(result!.to ?? result!.from);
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

  describe('a list of values, as the options of fetch', () => {
    it('offers the known values', () => {
      expect(labels('<fetch options="|">')).toContain('ForceOrder');
    });

    it('replaces the item under the cursor and keeps the others', () => {
      expect(pick('<fetch options="ForceOrder,Lo|">', 'LoopJoin')).toBe('<fetch options="ForceOrder,LoopJoin">');
      expect(pick('<fetch options="Lo|, ForceOrder">', 'LoopJoin')).toBe('<fetch options="LoopJoin, ForceOrder">');
      expect(pick('<fetch options="ForceOrder, |">', 'HashJoin')).toBe('<fetch options="ForceOrder, HashJoin">');
      expect(pick('<fetch options="ForceOrder,|,Mine">', 'HashJoin')).toBe('<fetch options="ForceOrder,HashJoin,Mine">');
    });

    it('does not offer a value that the list has already', () => {
      expect(labels('<fetch options="ForceOrder,|">')).not.toContain('ForceOrder');
    });

    it('closes a value that is not closed yet', () => {
      expect(pick('<fetch options="ForceOrder,Lo|', 'LoopJoin')).toBe('<fetch options="ForceOrder,LoopJoin"');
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
      expect(offered.length).toBe(AttributeData.CompletionConditionOperators.length);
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
      expect(labels('<link-entity alias="|"')).toEqual([]);
      expect(labels('<attribute alias="|"')).toEqual([]);
      expect(labels('<condition value="|"')).toEqual([]);
      expect(labels('<condition valueof="|"')).toEqual([]);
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
      expect(labels('<condition operator="|"')).toEqual(AttributeData.CompletionConditionOperators);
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
        expect(attributeValues(tag, attribute), `${tag} ${attribute}`).toEqual(['true', 'false']);
      }
    });

    it('boolean flags of fetch that have no boolean validator', () => {
      for (const attribute of ['returntotalrecordcount', 'aggregate', 'distinct', 'latematerialize', 'useraworderby']) {
        expect(attributeValues('fetch', attribute), attribute).toEqual(['true', 'false']);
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


describe('attribute value completion from the metadata of the environment', () => {
  const entities: NameSuggestion[] = [
    { logicalName: 'account', displayName: 'Account' },
    { logicalName: 'contact', displayName: 'Contact' },
    { logicalName: 'systemuser', displayName: 'User' }
  ];
  const columnsOf: Record<string, NameSuggestion[]> = {
    account: [{ logicalName: 'accountid', displayName: 'Account' }, { logicalName: 'name', displayName: 'Account Name' }],
    contact: [{ logicalName: 'fullname', displayName: 'Full Name' }, { logicalName: 'parentcustomerid', displayName: 'Company Name' }],
    systemuser: [{ logicalName: 'domainname', displayName: 'User Name' }]
  };

  let columnRequests: string[];

  function fakeNames(): MetadataNames {
    return {
      entities: () => of(entities),
      columns: (entityName, forJoin) => {
        columnRequests.push(`${entityName}${forJoin ? ' join' : ''}`);
        return of(columnsOf[entityName] ?? null);
      }
    };
  }

  beforeEach(() => columnRequests = []);

  /** `|` marks the cursor. */
  async function completeWith(textWithCursor: string, names: MetadataNames = fakeNames(), waitMs = 1000) {
    const pos = textWithCursor.indexOf('|');
    const doc = textWithCursor.replace('|', '');
    const state = EditorState.create({ doc, extensions: [xml({ elements: fetchXmlElementSpecs() })] });
    const context = new CompletionContext(state, pos, true);
    const result = await createAttributeValueCompletion(names, waitMs)(context);
    return { state, context, result };
  }

  async function labelsWith(textWithCursor: string, names?: MetadataNames): Promise<string[]> {
    return (await completeWith(textWithCursor, names)).result?.options.map(option => option.label) ?? [];
  }

  describe('with the filter of the lists on (PER-358)', () => {
    let asked: (string | null)[];
    let opened: number;

    function filtered(...hidden: string[]): MetadataNames {
      return {
        ...fakeNames(),
        filter: {
          hidden: table => {
            asked.push(table);
            return of({ hidden: new Set(hidden), name: 'Contoso Core' });
          },
          open: () => opened++
        }
      };
    }

    beforeEach(() => {
      asked = [];
      opened = 0;
    });

    it('leaves the hidden names out and says in the last row how many matches it hides', async () => {
      expect(await labelsWith('<fetch><entity name="|', filtered('contact', 'systemuser')))
        .toEqual(['account', 'Contoso Core hides 2 more']);
      expect(await labelsWith('<fetch><entity name="a|', filtered('contact', 'systemuser')))
        .toEqual(['account', 'Contoso Core hides 1 more']);
      expect(asked).toEqual([null, null]);
    });

    it('asks for the columns of the table, and keeps the value the attribute holds', async () => {
      expect(await labelsWith('<fetch><entity name="contact"><attribute name="fullname|" /></entity></fetch>',
        filtered('fullname', 'parentcustomerid'))).toEqual(['fullname', 'Contoso Core hides 1 more']);
      expect(asked).toEqual(['contact']);
    });

    it('has no last row when nothing of the matches is hidden', async () => {
      expect(await labelsWith('<fetch><entity name="acc|', filtered('contact'))).toEqual(['account']);
    });

    it('opens the dialog from the last row without changing the text', async () => {
      const { result } = await completeWith('<fetch><entity name="|', filtered('contact'));
      const row = result!.options[result!.options.length - 1];
      const view = { state: EditorState.create(), dispatch: vi.fn() };

      (row.apply as (view: unknown) => void)(view);

      expect(opened).toBe(1);
      expect(view.dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ changes: expect.anything() }));
    });
  });

  async function pickWith(textWithCursor: string, label: string): Promise<string> {
    const { state, result } = await completeWith(textWithCursor);
    const option = result!.options.find(candidate => candidate.label === label) as Completion;
    expect(option, label).toBeDefined();
    return state.sliceDoc(0, result!.from) + option.apply + state.sliceDoc(result!.to ?? result!.from);
  }

  describe('entities', () => {
    it('entity name and link-entity name: the logical name with the display name next to it', async () => {
      for (const tag of ['entity', 'link-entity']) {
        const { result } = await completeWith(`<fetch><${tag} name="|"`);
        expect(result!.options.map(option => option.label)).toEqual(['account', 'contact', 'systemuser']);
        expect(result!.options[0].detail).toBe('Account');
      }
    });

    it('inserts the logical name with the quotes the fixed lists use', async () => {
      expect(await pickWith('<fetch><entity name=|', 'systemuser')).toBe('<fetch><entity name="systemuser"');
      expect(await pickWith('<fetch><entity name=\'acc|\'/>', 'account')).toBe(`<fetch><entity name='account'/>`);
      expect(await pickWith('<fetch><entity name="contact|"/>', 'account')).toBe('<fetch><entity name="account"/>');
    });

    it('searches the display name as well, after the logical names that start with the text', async () => {
      expect(await labelsWith('<entity name="user|"')).toEqual(['systemuser']);
      expect(await labelsWith('<entity name="Cont|"')).toEqual(['contact']);
      const fromDisplayName = await labelsWith('<entity name="acc|"', {
        ...fakeNames(),
        entities: () => of([{ logicalName: 'new_thing', displayName: 'Accounting' }, { logicalName: 'account', displayName: 'Account' }])
      });
      expect(fromDisplayName).toEqual(['account', 'new_thing']);
    });

    it('does not take a list for an attribute that the element has no names for', async () => {
      expect(await labelsWith('<entity alias="|"')).toEqual([]);
      expect(await labelsWith('<condition value="|"')).toEqual([]);
    });
  });

  describe('columns', () => {
    it('attribute name: the columns of the entity it sits in', async () => {
      const { result } = await completeWith('<fetch><entity name="account"><attribute name="|"');
      expect(result!.options.map(option => option.label)).toEqual(['accountid', 'name']);
      expect(result!.options[1].detail).toBe('Account Name');
      expect(columnRequests).toEqual(['account']);
    });

    it('condition attribute and order attribute', async () => {
      expect(await labelsWith('<entity name="contact"><filter><condition attribute="|"')).toEqual(['fullname', 'parentcustomerid']);
      expect(await labelsWith('<entity name="contact"><order attribute="|"')).toEqual(['fullname', 'parentcustomerid']);
    });

    it('works without closing tags, and offers the column of the entity in a value that is already there', async () => {
      expect(await pickWith('<entity name="contact"><filter><condition attribute="fullname|" operator="eq"', 'parentcustomerid'))
        .toBe('<entity name="contact"><filter><condition attribute="parentcustomerid" operator="eq"');
    });

    it('goes up through a filter to the link-entity it sits in', async () => {
      const text = '<fetch><entity name="account"><link-entity name="contact" from="a" to="b"><filter><condition attribute="|"';
      expect(await labelsWith(text)).toEqual(['fullname', 'parentcustomerid']);
    });

    it('goes back to the entity after a closed link-entity', async () => {
      const text = '<entity name="account"><link-entity name="contact" from="a" to="b"><attribute name="x"/></link-entity><attribute name="|"';
      expect(await labelsWith(text)).toEqual(['accountid', 'name']);
    });

    it('from is a column of the link-entity itself, to a column of the entity around it', async () => {
      const text = (attribute: string) => `<entity name="account"><link-entity name="contact" ${attribute}`;
      expect(await labelsWith(text('from="|"'))).toEqual(['fullname', 'parentcustomerid']);
      expect(await labelsWith(text('to="|"'))).toEqual(['accountid', 'name']);
      expect(columnRequests).toEqual(['contact join', 'account join']);
    });

    it('from and to of a link-entity inside a link-entity', async () => {
      const text = (attribute: string) =>
        `<entity name="account"><link-entity name="contact" from="a" to="b"><filter/><link-entity name="systemuser" ${attribute}`;
      expect(await labelsWith(text('from="|"'))).toEqual(['domainname']);
      expect(await labelsWith(text('to="|"'))).toEqual(['fullname', 'parentcustomerid']);
    });

    it('gives nothing when the entity of the element has no name yet', async () => {
      expect(await labelsWith('<entity name=""><attribute name="|"')).toEqual([]);
      expect(await labelsWith('<attribute name="|"')).toEqual([]);
      expect(columnRequests).toEqual([]);
    });
  });

  describe('entityname of a condition or an order', () => {
    const head = '<fetch><entity name="account"><link-entity name="contact" from="a" to="b" alias="c"><link-entity name="systemuser" from="a" to="b"/></link-entity>';

    it('refers to a link-entity by its alias', async () => {
      expect(await labelsWith(`${head}<filter><condition entityname="c" attribute="|"`)).toEqual(['fullname', 'parentcustomerid']);
      expect(await labelsWith(`${head}<order entityname="c" attribute="|"`)).toEqual(['fullname', 'parentcustomerid']);
    });

    it('refers to a link-entity without an alias by its name', async () => {
      expect(await labelsWith(`${head}<filter><condition entityname="systemuser" attribute="|"`)).toEqual(['domainname']);
    });

    it('also accepts the name of the main entity and the name of a link-entity that has an alias, as the check does', async () => {
      expect(await labelsWith(`${head}<filter><condition entityname="account" attribute="|"`)).toEqual(['accountid', 'name']);
      expect(await labelsWith(`${head}<filter><condition entityname="contact" attribute="|"`)).toEqual(['fullname', 'parentcustomerid']);
    });

    it('gives nothing, not the columns of the parent, when it refers to nothing', async () => {
      expect(await labelsWith(`${head}<filter><condition entityname="nothing" attribute="|"`)).toEqual([]);
      expect(columnRequests).toEqual([]);
    });

    it('is ignored while empty', async () => {
      expect(await labelsWith(`${head}<filter><condition entityname="" attribute="|"`)).toEqual(['accountid', 'name']);
    });

    it('is looked for in the whole text, also when it is written after the attribute', async () => {
      expect(await labelsWith(`${head}<filter><condition attribute="|" entityname="c"`)).toEqual(['fullname', 'parentcustomerid']);
    });

    describe('follows the rule of the form (PER-203)', () => {
      const link = (attributes: string, body = '') => `<link-entity ${attributes} from="a" to="b">${body}</link-entity>`;
      const condition = (entityname: string) => `<filter><condition entityname="${entityname}" attribute="|"`;
      const order = (entityname: string) => `<order entityname="${entityname}" attribute="|"`;
      const query = (links: string, holder: string) => `<fetch><entity name="account">${links}${holder}`;

      it('gives nothing for a link that only filters the parent rows, directly under the entity', async () => {
        const text = query(link('name="contact" alias="c" link-type="any"'), condition('c'));
        expect(await labelsWith(text)).toEqual([]);
        expect(columnRequests).toEqual([]);
      });

      it('gives nothing for a link inside a filter, also when it is nested deeper', async () => {
        const inFilter = link('name="contact" alias="c" link-type="any"', link('name="systemuser" alias="u"'));
        const text = query(`<filter>${inFilter}</filter>`, condition('c'));
        expect(await labelsWith(text)).toEqual([]);
        expect(await labelsWith(query(`<filter>${inFilter}</filter>`, condition('u')))).toEqual([]);
        expect(columnRequests).toEqual([]);
      });

      it('gives a condition the columns of the main entity by its name, and an order those of the link with that alias (PER-428)', async () => {
        const links = link('name="contact" alias="account"');
        expect(await labelsWith(query(links, condition('account')))).toEqual(['accountid', 'name']);
        expect(await labelsWith(query(links, order('account')))).toEqual(['fullname', 'parentcustomerid']);
      });

      it('gives nothing for the name of a filtering link, and not the columns of another entity of that name', async () => {
        const text = query(link('name="contact" link-type="not any"'), order('contact'));
        expect(await labelsWith(text)).toEqual([]);
      });

      it('gives the columns of a link under another link-entity, even when its own type is a filter type', async () => {
        const inner = link('name="systemuser" alias="u" link-type="any"');
        expect(await labelsWith(query(link('name="contact"', inner), condition('u')))).toEqual(['domainname']);
      });

      it('gives nothing when two link-entities have the name', async () => {
        const text = query(link('name="contact"') + link('name="contact"'), condition('contact'));
        expect(await labelsWith(text)).toEqual([]);
        expect(columnRequests).toEqual([]);
      });

      it('gives nothing when the main entity and a link-entity have the name', async () => {
        const text = query(link('name="account"'), condition('account'));
        expect(await labelsWith(text)).toEqual([]);
        expect(columnRequests).toEqual([]);
      });

      it('gives the columns of the main entity to an order by that name (PER-413)', async () => {
        expect(await labelsWith(query(link('name="account"'), order('account')))).toEqual(['accountid', 'name']);
      });

      it('gives nothing when an alias repeats beside the link of a subquery (PER-418)', async () => {
        const subquery = link('name="account" alias="e" link-type="exists"', link('name="contact" alias="u"') + link('name="contact" alias="v"'));
        expect(await labelsWith(query(link('name="contact" alias="v"') + subquery, condition('u')))).toEqual([]);
        expect(columnRequests).toEqual([]);
      });

      it('gives the columns of a link of a subquery while no alias repeats', async () => {
        const subquery = link('name="account" alias="e" link-type="exists"', link('name="contact" alias="u"') + link('name="contact" alias="w"'));
        expect(await labelsWith(query(link('name="contact" alias="v"') + subquery, condition('u')))).toEqual(['fullname', 'parentcustomerid']);
      });

      it('gives the columns when the alias settles what the name leaves open', async () => {
        const links = link('name="contact" alias="first"') + link('name="contact" alias="second"');
        expect(await labelsWith(query(links, condition('first')))).toEqual(['fullname', 'parentcustomerid']);
        expect(await labelsWith(query(link('name="account" alias="a"'), condition('a')))).toEqual(['accountid', 'name']);
      });

      it('gives nothing in an order for a link of the type exists, but still in a condition', async () => {
        const links = link('name="contact" alias="c" link-type="exists"');
        expect(await labelsWith(query(links, order('c')))).toEqual([]);
        expect(await labelsWith(query(links, condition('c')))).toEqual(['fullname', 'parentcustomerid']);
      });

      for (const type of ['exists', 'in', 'matchfirstrowusingcrossapply']) {
        it(`gives nothing in an order for a link inside a link of type ${type}, but still in a condition`, async () => {
          const links = link(`name="account" alias="a" link-type="${type}"`, link('name="contact" alias="c"'));
          expect(await labelsWith(query(links, order('c')))).toEqual([]);
          expect(await labelsWith(query(links, condition('c')))).toEqual(['fullname', 'parentcustomerid']);
        });
      }

      it('gives the columns of the main entity to an order that names it, when only a subquery has a link to it', async () => {
        const links = link('name="contact" alias="c" link-type="exists"', link('name="account"'));
        expect(await labelsWith(query(links, order('account')))).toEqual(['accountid', 'name']);
      });

      it('gives nothing for a condition or an order inside a link-entity, whatever the entityname is', async () => {
        const inCondition = `<filter><condition entityname="contact" attribute="|"`;
        expect(await labelsWith(query(link('name="contact"', inCondition), ''))).toEqual([]);
        expect(await labelsWith(query(link('name="contact"', order('contact')), ''))).toEqual([]);
        expect(columnRequests).toEqual([]);
      });

      it('gives the columns of the main entity for its name, and of an inner link for its alias, when the link is not filtering', async () => {
        const links = link('name="contact" alias="c"', link('name="systemuser" alias="u"'));
        expect(await labelsWith(query(links, condition('account')))).toEqual(['accountid', 'name']);
        expect(await labelsWith(query(links, condition('u')))).toEqual(['domainname']);
      });
    });

    it('is lost in an unclosed quote, without an error', async () => {
      await expect(completeWith(`${head}<filter><condition entityname="c attribute="|"`)).resolves.not.toThrow();
    });
  });

  describe('when there is nothing to offer', () => {
    it('no names (no environment, a failed load, an unknown entity): no list', async () => {
      const none: MetadataNames = { entities: () => of(null), columns: () => of(null) };
      expect((await completeWith('<entity name="|"', none)).result).toBeNull();
      expect((await completeWith('<entity name="a"><attribute name="|"', none)).result).toBeNull();
    });

    it('an editor without a lookup still completes the fixed lists and nothing else', () => {
      expect(labelsOf(attributeValueCompletion, '<condition operator="|"').length).toBe(AttributeData.CompletionConditionOperators.length);
      expect(labelsOf(attributeValueCompletion, '<entity name="|"')).toEqual([]);
    });

    it('the fixed lists do not ask for names', async () => {
      const names: MetadataNames = {
        entities: () => { throw new Error('asked'); },
        columns: () => { throw new Error('asked'); }
      };
      expect((await labelsWith('<filter type="|"', names))).toEqual(['and', 'or']);
    });

    it('waits for a sign-in no longer than the limit', async () => {
      const waiting: MetadataNames = { entities: () => NEVER, columns: () => NEVER };
      const started = Date.now();
      const { result } = await completeWith('<entity name="|"', waiting, 30);

      expect(result).toBeNull();
      expect(Date.now() - started).toBeLessThan(1000);
    });

    it('lets go of the stream when the editor aborts the query', async () => {
      const source = new Subject<NameSuggestion[]>();
      let subscribers = 0;
      const names: MetadataNames = {
        entities: () => new Observable<NameSuggestion[]>(subscriber => {
          subscribers++;
          const inner = source.subscribe(subscriber);
          return () => { subscribers--; inner.unsubscribe(); };
        }),
        columns: () => NEVER
      };
      const state = EditorState.create({ doc: '<entity name=""', extensions: [xml({ elements: fetchXmlElementSpecs() })] });
      const context = new CompletionContext(state, '<entity name="'.length, true);

      const pending = createAttributeValueCompletion(names, 60000)(context) as Promise<CompletionResult | null>;
      expect(subscribers).toBe(1);

      (context as unknown as { abortListeners: (() => void)[] }).abortListeners.forEach(listener => listener());

      expect(await pending).toBeNull();
      expect(subscribers).toBe(0);
    });
  });

  function labelsOf(source: typeof attributeValueCompletion, textWithCursor: string): string[] {
    const pos = textWithCursor.indexOf('|');
    const state = EditorState.create({ doc: textWithCursor.replace('|', ''), extensions: [xml({ elements: fetchXmlElementSpecs() })] });
    const result = source(new CompletionContext(state, pos, true)) as CompletionResult | null;
    return result?.options.map(option => option.label) ?? [];
  }
});
