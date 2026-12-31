import { Pipe, PipeTransform } from '@angular/core';
import { ListFilterView, ListNoun, filteredEmptyText } from '../models/list-filter';

@Pipe({ name: 'listFilterEmpty' })
export class ListFilterEmptyPipe implements PipeTransform {
  transform(view: ListFilterView | null | undefined, noun: ListNoun): string {
    return filteredEmptyText(view, noun);
  }
}
