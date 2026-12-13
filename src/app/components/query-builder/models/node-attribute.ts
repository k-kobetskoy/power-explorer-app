import { BehaviorSubject, Subject, Observable } from 'rxjs';
import { AttributeDisplayValues as AttributeDisplayValues } from './attribute-display-values';
import { QueryNode } from './query-node';
import { IAttributeData } from './constants/attribute-data';
import { ValidationResult, ValidationService } from '../services/validation.service';
import { IAttributeValidators } from '../services/attribute-services/abstract/i-attribute-validators';
import { QueryNodeData } from './constants/query-node-data';

export class NodeAttribute {
    parentNode: QueryNode;
    editorName: string;
    order: number;
    value$ = new BehaviorSubject<string>('');
    validators: IAttributeValidators;
    attributeDisplayValues: AttributeDisplayValues;
    destroyed$ = new Subject<void>();
    parserValidation: boolean;
    validationResult$: Observable<ValidationResult>;

    constructor(
        private validationService: ValidationService,
        node: QueryNode,
        validators: IAttributeValidators,
        attributeData: IAttributeData,
        value?: string,
        parserValidation: boolean = false
    ) {
        this.parentNode = node;
        this.editorName = attributeData.EditorName;
        this.validators = validators;
        this.order = attributeData.Order;
        this.parserValidation = parserValidation;
        if (value) {
            this.value$.next(value);
        }

        this.attributeDisplayValues = new AttributeDisplayValues(
            this,
            this.value$,
            attributeData.EditorName,
            attributeData.TreeViewName,
            attributeData.TreeViewDisplayStyle,
            attributeData.IgnoreFalseValues ?? false
        );

        this.validationResult$ = this.validationService.setupNodeAttributeValidation(this);
    }

    dispose() {
        this.destroyed$.next();
        this.destroyed$.complete();
    }


    getRootNode(): QueryNode {
        if (this.parentNode.nodeName === QueryNodeData.Fetch.NodeName) {
            return this.parentNode;
        }

        return this.parentNode.rootNode;
    }
}