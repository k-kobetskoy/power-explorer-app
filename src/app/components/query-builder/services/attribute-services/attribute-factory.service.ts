import { Injectable } from '@angular/core';
import { IAttributeFactory } from './abstract/i-attribute-validators-factory';
import { NodeAttribute } from '../../models/node-attribute';
import { QueryNode } from '../../models/query-node';
import { getAttributeData } from '../../models/constants/attribute-data';
import { NodeTag, findAttributeType, isNodeTag } from '../../models/node-types';
import { ValidationService } from '../validation.service';
import { ValidatorCatalogService } from './validator-catalog.service';

/**
 * The one attribute factory: what an attribute looks like and which validators it has comes from the node
 * type registry. A name the registry does not know (possible only when unknown attributes are let through)
 * becomes a plain pass-through attribute without validators.
 */
@Injectable({ providedIn: 'root' })
export class AttributeFactoryService implements IAttributeFactory {

  constructor(
    private validationService: ValidationService,
    private validatorCatalog: ValidatorCatalogService
  ) { }

  createAttribute(attributeName: string, node: QueryNode, value?: string): NodeAttribute {
    const tag = (isNodeTag(node.tagName) ? node.tagName : null) as NodeTag;
    const attributeType = tag ? findAttributeType(tag, attributeName) : undefined;

    const attribute = new NodeAttribute(
      node,
      this.validatorCatalog.getAttributeValidators(attributeType?.validators),
      getAttributeData(tag, attributeName),
      value
    );

    attribute.validationResult$ = this.validationService.setupNodeAttributeValidation(attribute);

    return attribute;
  }
}
