import { ExecuteState, HintGroup, MAX_LISTED_ERRORS, buildHint, canRun, isStillChecking, label } from './execute-hint';

describe('Execute hint', () => {
  const state = (overrides: Partial<ExecuteState> = {}): ExecuteState =>
    ({ isValid: false, skipValidation: false, hasEntity: true, source: 'tree', editorText: '', ...overrides });
  const group = (type: string, text: string, ...errors: string[]): HintGroup => ({ type, text, errors });

  it('says nothing while Execute is on', () => {
    expect(buildHint(state({ isValid: true }), [])).toBeNull();
    expect(buildHint(state({ skipValidation: true }), [group('Entity', 'x', 'e')])).toBeNull();
  });

  it('counts the errors in the title, one or many', () => {
    expect(buildHint(state(), [group('Entity', 'account', 'a')])!.title).toBe('Fix 1 error to run the query');
    expect(buildHint(state(), [group('Entity', 'account', 'a'), group('Attribute', 'x', 'b', 'c')])!.title).toBe('Fix 3 errors to run the query');
  });

  it('lists the errors per node in the given order', () => {
    const hint = buildHint(state(), [group('Entity', 'account', 'a'), group('Attribute', 'x', 'b', 'c')]);

    expect(hint!.groups.map(listed => [listed.type, listed.errors])).toEqual([['Entity', ['a']], ['Attribute', ['b', 'c']]]);
    expect(hint!.more).toBe(0);
  });

  it('lists at most five errors and counts the rest', () => {
    const hint = buildHint(state(), [group('Attribute', 'a', '1', '2', '3'), group('Attribute', 'b', '4', '5', '6', '7')]);

    expect(hint!.groups.reduce((sum, listed) => sum + listed.errors.length, 0)).toBe(MAX_LISTED_ERRORS);
    expect(hint!.groups[1].errors).toEqual(['4', '5']);
    expect(hint!.more).toBe(2);
    expect(hint!.title).toBe('Fix 7 errors to run the query');
    expect(hint!.description).toContain('2 more, marked with ! in the tree');
  });

  it('reads for a screen reader without two full stops in a row', () => {
    const hint = buildHint(state(), [group('Order', 'a', 'Order needs an attribute.', 'The value is not "0".')]);

    expect(hint!.description).not.toContain('..');
    expect(hint!.description).toBe('Fix 2 errors to run the query. Order a: Order needs an attribute. The value is not "0"');
  });

  it('drops a node that comes after the limit', () => {
    const hint = buildHint(state(), [group('Attribute', 'a', '1', '2', '3', '4', '5'), group('Order', 'b', '6')]);

    expect(hint!.groups.length).toBe(1);
    expect(hint!.more).toBe(1);
  });

  it('waits for the environment when the query is not valid and there is nothing to fix', () => {
    expect(buildHint(state(), [])!.note).toBe('Waiting for the environment to check the names in the query.');
  });

  it('says what is missing when Skip validation is on', () => {
    expect(buildHint(state({ skipValidation: true, hasEntity: false }), [])!.note).toBe('Add an entity to run the query.');
    expect(buildHint(state({ skipValidation: true, source: 'editor', editorText: ' ' }), [])!.note).toBe('The XML editor is empty. Enter a query to run it.');
  });

  it('names a node by its kind, and by what the tree shows when that says more', () => {
    expect(label(group('Entity', 'account'))).toBe('Entity account');
    expect(label(group('Query', ''))).toBe('Query');
    expect(label(group('Fetch', 'Fetch'))).toBe('Fetch');
  });

  it('runs a valid query, or with Skip validation an entity, or the text of the editor', () => {
    expect(canRun(state({ isValid: true }))).toBe(true);
    expect(canRun(state())).toBe(false);
    expect(canRun(state({ skipValidation: true }))).toBe(true);
    expect(canRun(state({ skipValidation: true, hasEntity: false }))).toBe(false);
    expect(canRun(state({ skipValidation: true, source: 'editor', editorText: 'x' }))).toBe(true);
  });

  it('tells apart "still checking" from an error: not valid, and nothing to fix', () => {
    expect(isStillChecking(false, 0)).toBe(true);
    expect(isStillChecking(false, 2)).toBe(false);
    expect(isStillChecking(true, 0)).toBe(false);
  });

  describe('with edits in the editor that the tree does not have', () => {
    const unparsed = (overrides: Partial<ExecuteState> = {}) => state({ unparsedEdits: true, ...overrides });

    it('puts the edits above the errors, and names the errors as those of the current tree', () => {
      const hint = buildHint(unparsed(), [group('Entity', 'account', 'a'), group('Attribute', 'x', 'b', 'c')]);

      expect(hint!.unparsed).toEqual({ title: 'The XML editor has unparsed edits', body: 'Press Parse to load them into the query tree.' });
      expect(hint!.title).toBe('Or fix 3 errors in the current tree');
      expect(buildHint(unparsed(), [group('Entity', 'account', 'a')])!.title).toBe('Or fix 1 error in the current tree');
    });

    it('is part of what the screen reader gets, first', () => {
      const hint = buildHint(unparsed(), [group('Entity', 'account', 'a')]);

      expect(hint!.description).toBe('The XML editor has unparsed edits. Press Parse to load them into the query tree. Or fix 1 error in the current tree. Entity account: a');
    });

    it('stands above the note when there is no list', () => {
      const waiting = buildHint(unparsed(), []);
      const noEntity = buildHint(unparsed({ skipValidation: true, hasEntity: false }), []);

      expect(waiting!.unparsed).not.toBeNull();
      expect(waiting!.note).toBe('Waiting for the environment to check the names in the query.');
      expect(waiting!.description).toBe('The XML editor has unparsed edits. Press Parse to load them into the query tree. Waiting for the environment to check the names in the query.');
      expect(noEntity!.unparsed).not.toBeNull();
      expect(noEntity!.note).toBe('Add an entity to run the query.');
    });

    it('is not there when the editor text is what runs', () => {
      const hint = buildHint(unparsed({ skipValidation: true, source: 'editor', editorText: ' ' }), []);

      expect(hint!.unparsed).toBeNull();
      expect(hint!.note).toBe('The XML editor is empty. Enter a query to run it.');
    });

    it('is not there without edits, and the title is as it was', () => {
      const hint = buildHint(state({ unparsedEdits: false }), [group('Entity', 'account', 'a')]);

      expect(hint!.unparsed).toBeNull();
      expect(hint!.title).toBe('Fix 1 error to run the query');
    });

    it('says nothing while Execute is on', () => {
      expect(buildHint(unparsed({ isValid: true }), [])).toBeNull();
    });
  });
});
