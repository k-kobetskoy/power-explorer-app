import { AccountInfo } from '../models/account-info';
import { EnvironmentModel } from '../models/environment-model';

export interface LabelledTab {
  id: string;
  environment: EnvironmentModel | null;
  account: AccountInfo | null;
  /** The tab has not reached the query builder yet */
  isNew: boolean;
}

/** `user` and `number` tell apart tabs of one environment. The strip may drop `user`, never `number` */
export interface TabLabel {
  name: string;
  user: string;
  number: string;
}

/** The label with nothing cut or dropped */
export const fullLabel = ({ name, user, number }: TabLabel): string => name + user + number;

const identity = (account: AccountInfo | null): string =>
  account?.homeAccountId ?? account?.username ?? account?.name ?? '';

const firstName = (account: AccountInfo): string => (account.name || account.username || '').split(' ')[0];

/** The names of the tabs. Remembers the numbers, so a tab keeps its number when another one closes */
export class TabLabels {
  private readonly numbers = new Map<string, { key: string; number: number }>();

  of(tabs: LabelledTab[]): Map<string, TabLabel> {
    this.giveNumbers(tabs);
    return new Map(tabs.map(tab => [tab.id, this.label(tab, tabs)]));
  }

  private giveNumbers(tabs: LabelledTab[]): void {
    const keys = new Map(tabs.filter(tab => tab.environment)
      .map(tab => [tab.id, `${tab.environment!.apiUrl} ${identity(tab.account)}`]));
    for (const [id, { key }] of this.numbers) {
      if (keys.get(id) !== key) {
        this.numbers.delete(id);
      }
    }
    for (const [id, key] of keys) {
      if (this.numbers.has(id)) {
        continue;
      }
      const taken = new Set([...this.numbers.values()].filter(other => other.key === key).map(other => other.number));
      let number = 1;
      while (taken.has(number)) {
        number++;
      }
      this.numbers.set(id, { key, number });
    }
  }

  private label(tab: LabelledTab, tabs: LabelledTab[]): TabLabel {
    if (!tab.environment) {
      return { name: tab.isNew && !tab.account ? 'New tab' : 'No environment', user: '', number: '' };
    }
    let user = '';
    const others = tabs.filter(other => other.account && other.environment?.apiUrl === tab.environment!.apiUrl
      && identity(other.account) !== identity(tab.account));
    if (tab.account && others.length) {
      const sharedFirstName = others.some(other => firstName(other.account!) === firstName(tab.account!));
      user = ` · ${sharedFirstName ? (tab.account.username ?? '').split('@')[0] : firstName(tab.account)}`;
    }
    const number = this.numbers.get(tab.id)!.number;
    return { name: tab.environment.friendlyName, user, number: number > 1 ? ` (${number})` : '' };
  }
}
