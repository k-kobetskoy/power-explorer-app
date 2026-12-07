import { FormControl } from '@angular/forms';
import { BehaviorSubject } from 'rxjs';
import { suggestions$ } from './suggestions';

describe('suggestions$', () => {
  const items = [
    { logicalName: 'name', displayName: 'Name' },
    { logicalName: 'city', displayName: 'City' }
  ];

  it('filters by the text typed so far', () => {
    const control = new FormControl('');
    const results: string[][] = [];
    suggestions$(control, new BehaviorSubject(items)).subscribe(found => results.push(found.map(item => item.logicalName)));

    control.setValue('cit');

    expect(results).toEqual([['name', 'city'], ['city']]);
  });

  it('starts a late subscriber from the text the control holds then, not from the text it held at setup', () => {
    const control = new FormControl('name');
    const suggestions = suggestions$(control, new BehaviorSubject(items));

    control.setValue('cit');

    let first: string[];
    suggestions.subscribe(found => first = found.map(item => item.logicalName));
    expect(first).toEqual(['city']);
  });
});
