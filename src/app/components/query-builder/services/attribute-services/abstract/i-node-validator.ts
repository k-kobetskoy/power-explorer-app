import { Observable } from 'rxjs';
import { QueryNode } from "../../../models/query-node";
import { ValidationResult } from '../../../models/validation-result';

export interface INodeValidator {
    validate(node: QueryNode): Observable<ValidationResult>;
}
