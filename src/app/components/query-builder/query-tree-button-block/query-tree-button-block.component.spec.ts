import { BehaviorSubject, NEVER } from 'rxjs';
import { QueryNode } from '../models/query-node';
import { QueryTreeButtonBlockComponent } from './query-tree-button-block.component';

describe('QueryTreeButtonBlockComponent', () => {
  it('executes the rendered XML once and announces the request', () => {
    const entityNode = {} as QueryNode;
    const executor = jasmine.createSpyObj('XmlExecutorService', ['execute']);
    const render = jasmine.createSpyObj('QueryRenderService', ['renderXmlRequest']);
    render.renderXmlRequest.and.returnValue('<fetch />');
    const tree = {
      validationResult$: NEVER,
      getNodeTree: () => new BehaviorSubject({ root: { next: entityNode } })
    };
    const component = new QueryTreeButtonBlockComponent(tree as any, executor, render);
    const emitted: any[] = [];
    component.executeXmlRequest.subscribe(event => emitted.push(event));

    component.execute();

    expect(executor.execute).toHaveBeenCalledOnceWith('<fetch />', entityNode);
    expect(emitted).toEqual([{ xml: '<fetch />', entityNode }]);
  });
});
