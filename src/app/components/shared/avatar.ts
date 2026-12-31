import { AccountInfo } from '../../models/account-info';

export function accountName(account: AccountInfo): string {
  return account.name || account.username || '';
}

export function initials(name: string): string {
  return name.split(' ').map(part => part[0]).join('').substring(0, 2).toUpperCase();
}

/** Dark enough for white initials in both themes, whatever the hue */
export function avatarColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return `hsl(${hash % 360}, 30%, 35%)`;
}
