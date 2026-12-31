export interface ViewsResponse<R> {
  value: R[];
}

interface ViewRow {
  name?: string;
  description?: string | null;
  querytype: number;
}

export interface SystemViewRow extends ViewRow {
  savedqueryid: string;
  isdefault?: boolean;
}

export interface PersonalViewRow extends ViewRow {
  userqueryid: string;
}
