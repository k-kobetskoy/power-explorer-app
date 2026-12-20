import { getPageableQueryPage, readEntityName, readPagingCookie, sanitizeForTransmission, withPage } from './fetch-xml-request';

describe('FetchXML request helpers', () => {
  describe('readEntityName', () => {
    it('reads the name of the primary entity, not of a link-entity', () => {
      expect(readEntityName(`<fetch><entity name='account'><link-entity name="contact" /></entity></fetch>`)).toBe('account');
    });

    it('still reads it when the text is broken or holds an unknown element', () => {
      expect(readEntityName('<fetch><mystery><entity foo="a name=\'x\'" name = "account"><attribute</fetch>')).toBe('account');
    });

    it('ignores a commented-out entity', () => {
      expect(readEntityName('<fetch><!-- <entity name="contact"> --><entity name="account"/></fetch>')).toBe('account');
    });

    it('is null without a named entity', () => {
      expect(readEntityName('<fetch><entity /></fetch>')).toBeNull();
      expect(readEntityName('<fetch><entity name=" " /></fetch>')).toBeNull();
      expect(readEntityName('<fetch><link-entity name="contact" /></fetch>')).toBeNull();
      expect(readEntityName('')).toBeNull();
    });
  });

  it('sends text with an unknown element or a syntax error as it is', () => {
    const unknown = '<fetch><entity name="account"><mystery a="1"><attribute name="name" /></mystery></entity></fetch>';
    const broken = '<fetch><entity name="account"><attribute name="name"></fetch>';

    expect(sanitizeForTransmission(unknown)).toBe(unknown);
    expect(sanitizeForTransmission(broken)).toBe(broken);
  });

  it('keeps quotes and ">" in values intact', () => {
    const xml = `<fetch>\n  <condition value='say  "hi" > now' />\n  <value>O'Brien  Jr</value>\n  <value>  </value>\n</fetch>`;

    expect(sanitizeForTransmission(xml)).toBe(`<fetch> <condition value='say  "hi" > now' /> <value>O'Brien  Jr</value> <value>  </value> </fetch>`);
  });

  it('replaces the page and the cookie the query already has', () => {
    const xml = `<fetch count="3" page='2' paging-cookie="old"><entity name="account" /></fetch>`;

    expect(getPageableQueryPage(xml)).toBe(2);
    expect(withPage(xml, 3, '<c a="1" />')).toBe(
      '<fetch count="3" page="3" paging-cookie="&lt;c a=&quot;1&quot; /&gt;"><entity name="account" /></fetch>');
  });

  it('has no cookie for a missing or broken annotation', () => {
    expect(readPagingCookie(undefined)).toBeNull();
    expect(readPagingCookie('<cookie pagingcookie="%25E0%25A4" />')).toBeNull();
  });
});
