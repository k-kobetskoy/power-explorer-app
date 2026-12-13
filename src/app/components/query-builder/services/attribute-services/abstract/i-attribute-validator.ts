import { Observable } from 'rxjs';
import { NodeAttribute } from "../../../models/node-attribute";
import { ValidationResult } from '../../../models/validation-result';

export interface IAttributeValidator {
    validate(attribute: NodeAttribute): Observable<ValidationResult>;
}
