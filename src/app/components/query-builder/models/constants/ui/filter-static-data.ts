import { UiInputProperty } from "../../abstract/ui-input-property";
import { CONDITION_OPERATORS, OperatorColumn, OperatorDefinition, findOperator, operatorsFor, takesWholeNumber } from '../condition-operators';

const toOptions = (definitions: OperatorDefinition[]): UiInputProperty[] =>
    definitions.map(definition => ({ name: definition.label, value: definition.value }));

export const FILTER_TYPES = ['and', 'or'];

const namesOf = (matches: (definition: OperatorDefinition) => boolean): readonly string[] =>
    CONDITION_OPERATORS.filter(matches).map(definition => definition.value);

export class FilterStaticData {
    /** Operator of a new condition; every operator list below contains it. */
    static readonly DefaultOperator = 'eq';

    /** Operators of the lists below that take no value. */
    static readonly ValuelessOperators: readonly string[] = namesOf(definition => definition.values === 'none');

    /** Operators that take several values, each in its own value node. */
    static readonly MultiValueOperators: readonly string[] = namesOf(definition => definition.values === 'two' || definition.values === 'many');

    /** Multi-value operators that take exactly two values. */
    static readonly TwoValueOperators: readonly string[] = namesOf(definition => definition.values === 'two');

    /** Operators whose value is a whole number (a count, a year, a fiscal period), whatever the column type. */
    static readonly IntegerOperators: readonly string[] = namesOf(takesWholeNumber);

    static isMultiValueOperator(operator: string): boolean {
        const values = findOperator(operator)?.values;
        return values === 'two' || values === 'many';
    }

    static isTwoValueOperator(operator: string): boolean {
        return findOperator(operator)?.values === 'two';
    }

    static isValuelessOperator(operator: string): boolean {
        return findOperator(operator)?.values === 'none';
    }

    static isIntegerOperator(operator: string): boolean {
        return takesWholeNumber(findOperator(operator));
    }

    static readonly FilterTypes: UiInputProperty[] =
        [
            { name: 'And', value: 'and' },
            { name: 'Or', value: 'or' },
        ];
    /** The operators the select of a column offers, in the order of the catalog. */
    static operatorOptions(attributeType: string, facts?: Omit<OperatorColumn, 'type'>): UiInputProperty[] {
        return toOptions(operatorsFor(attributeType, facts));
    }
}
