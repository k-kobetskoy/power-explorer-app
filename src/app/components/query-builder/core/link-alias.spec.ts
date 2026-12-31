import { linkAliasFor } from './link-alias';

describe('linkAliasFor', () => {
  it('gives nothing when the setting is off', () => {
    expect(linkAliasFor('contact', 'none', [])).toBe('');
  });

  it.each([
    ['contact', 'con'],
    ['new_project', 'pro'],
    ['new_project_task', 'pt'],
    ['msdyn_work_order_type', 'wot'],
    ['Contact', 'con'],
    ['uom', 'uom'],
    // A short form that would start with a digit is no alias
    ['new_2fa', 'new_2fa']
  ])('shortens %s to %s', (table, alias) => {
    expect(linkAliasFor(table, 'short', [])).toBe(alias);
  });

  it('uses the whole name of the table', () => {
    expect(linkAliasFor('new_project_task', 'table', [])).toBe('new_project_task');
  });

  it('adds a number to a taken name, in any case', () => {
    expect(linkAliasFor('contact', 'short', ['CON'])).toBe('con2');
    expect(linkAliasFor('contact', 'short', ['con', 'Con2'])).toBe('con3');
    expect(linkAliasFor('contact', 'table', ['contact'])).toBe('contact2');
  });

  it.each(['', 'two words', '1abc'])('gives nothing for the text "%s", which is no table name', table => {
    expect(linkAliasFor(table, 'table', [])).toBe('');
  });
});
