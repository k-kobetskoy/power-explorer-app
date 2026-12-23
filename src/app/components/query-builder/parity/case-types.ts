/**
 * The shape of the parity cases. Nothing here knows the query model: the cases are data that any implementation
 * of the validation can be run against.
 */

/**
 * A node by its place: tags from under the fetch, with the index among the siblings of the same tag when it is not
 * the first, as in `entity/filter/condition[1]`. The fetch is `fetch`. `query` stands for the query as a whole.
 */
export type NodePath = string;

export const QUERY: NodePath = 'query';

export interface ReportedError {
  message: string;
  /** The attribute whose input shows the error. */
  field?: string;
  /** A form shows it for a new node only after the user leaves the field. */
  afterLeave?: true;
  /** What to do about an error that no input shows. */
  remedy?: string;
}

export interface ExpectedError extends ReportedError {
  /** Only follows from another error: the node has it, Execute does not list it. */
  consequence?: true;
  /** On a node that is turned off: the node has it, Execute does not list it. */
  off?: true;
}

export type ErrorsByNode<E = ReportedError> = Record<NodePath, E[]>;

export interface Expectation {
  canExecute: boolean;
  /** Every error of every node, in any order. A node that is not named has none. */
  errors?: ErrorsByNode<ExpectedError>;
  /** What Execute lists, when it is not `errors` without the consequence errors and the turned-off nodes. */
  executeErrors?: ErrorsByNode;
  /** The nodes that are still being checked: no verdict yet, or a "not valid" one without a reason. */
  checking?: NodePath[];
  /** The requests sent since the previous step, such as `entities` or `columns:account`. Not checked when absent. */
  requests?: string[];
}

export type EnvironmentName = 'main' | 'other' | 'none';

export type RequestKind =
  | 'entities' | 'columns' | 'joinColumns' | 'hierarchyKeys' | 'relationships' | 'options' | 'lookupTargets' | 'dateColumns';

/** `wait`: no answer yet. `fail`: a server error. `signIn`: the request is not sent because a sign-in is needed. */
export type ServerAnswer = 'ok' | 'wait' | 'fail' | 'signIn';

/** A kind that is not named is answered. */
export type ServerBehaviour = Partial<Record<RequestKind, ServerAnswer>>;

export type ParityEvent =
  /** The server answers differently from now on; requests that wait get the new answer. */
  | { server: ServerBehaviour }
  | { environment: EnvironmentName }
  /** Reload of the metadata. */
  | { reload: true }
  | { signInCompleted: true };

export interface ParityStep {
  event: ParityEvent;
  expected: Expectation;
}

export interface ParityCase {
  name: string;
  xml: string;
  /** Default: `main`. */
  environment?: EnvironmentName;
  server?: ServerBehaviour;
  expected: Expectation;
  then?: ParityStep[];
  /**
   * `D1` to `D11` are changes the new model makes on purpose (design note of PER-236, section 8): a case shows
   * the new behaviour where the change is already made. Any other text describes a suspected bug.
   */
  quirk?: string;
}

export interface RuleCases {
  /** A validator id of the node type registry, or `requiredNodes`. */
  rule: string;
  /** No error at all, and Execute is on. */
  valid: ParityCase[];
  /** The rule reports an error, and Execute is off. */
  error: ParityCase[];
  /** Edges of the rule, either way. */
  boundary: ParityCase[];
}

export interface RoundTripCase {
  name: string;
  xml: string;
  /** The text after Parse, when it is not `xml` itself. */
  expected?: string;
  quirk?: string;
}
