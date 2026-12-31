import { toFormColumns, toViewColumns } from './column-sources';

const FORM = '<form><tabs><tab><columns><column><sections><section><rows><row>'
  + '<cell><control id="name" classid="{a}" datafieldname="name" /></cell>'
  + '<cell><control id="subgrid" classid="{b}" /></cell>'
  + '</row></rows></section></sections></column></columns></tab></tabs>'
  + '<header><rows><row><cell><control id="header_ownerid" datafieldname="OwnerId" /></cell></row></rows></header>'
  + '<hiddencontrols><data id="secret" datafieldname="secret" /></hiddencontrols></form>';

const VIEW = '<fetch version="1.0"><entity name="account">'
  + '<attribute name="name" /><attribute name="telephone1" />'
  + '<order attribute="createdon" />'
  + '<link-entity name="contact" from="contactid" to="primarycontactid"><attribute name="fullname" /></link-entity>'
  + '</entity></fetch>';

describe('toFormColumns', () => {
  it('gives the columns of the controls of every form once, in lower case', () => {
    const second = '<form><control datafieldname="name" /><control datafieldname="telephone1" /></form>';

    expect(toFormColumns({ value: [{ formxml: FORM }, { formxml: second }] })).toEqual(['name', 'ownerid', 'telephone1']);
  });

  it('skips a form without XML or with XML that cannot be read', () => {
    expect(toFormColumns({ value: [{ formxml: null }, {}, { formxml: '<form><control' }] })).toEqual([]);
    expect(toFormColumns({})).toEqual([]);
  });
});

describe('toViewColumns', () => {
  it('gives the columns of the main table only', () => {
    expect(toViewColumns({ value: [{ fetchxml: VIEW }] })).toEqual(['name', 'telephone1']);
  });

  it('puts the views together and skips one without XML', () => {
    const second = '<fetch><entity name="account"><attribute name="Name" /><attribute name="revenue" /></entity></fetch>';

    expect(toViewColumns({ value: [{ fetchxml: VIEW }, { fetchxml: null }, { fetchxml: second }] }))
      .toEqual(['name', 'telephone1', 'revenue']);
  });
});
