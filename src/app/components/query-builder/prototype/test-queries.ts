// PER-236 prototype. Test data only.

/**
 * A copy of the generator of parse-benchmark.spec.ts (importing a spec would run it): link-entity blocks of
 * 7 nodes and a few root conditions.
 */
export function linkHeavyQuery(targetNodes: number): { text: string; nodeCount: number } {
  return generate(targetNodes, targetNodes - 2, () => '');
}

/**
 * Half of the nodes in link-entity blocks, half root conditions, every second one with `entityname`: the worst
 * case for the rules that look at the whole tree.
 */
export function entityNameQuery(targetNodes: number): { text: string; nodeCount: number } {
  return generate(targetNodes, Math.floor(targetNodes / 2), (i, links) => i % 2 ? ` entityname="c${i % links}"` : '');
}

function generate(targetNodes: number, linkBudget: number, entityName: (i: number, links: number) => string) {
  const lines: string[] = ['<fetch top="50">', '  <entity name="account">'];
  let nodeCount = 2;
  let links = 0;

  while (nodeCount + 7 <= linkBudget) {
    lines.push(
      `    <link-entity name="contact" from="parentcustomerid" to="accountid" alias="c${links}">`,
      `      <attribute name="fullname" />`,
      `      <attribute name="emailaddress1" alias="mail${links}" />`,
      `      <filter type="or">`,
      `        <condition attribute="statecode" operator="in">`,
      `          <value>${links}</value>`,
      `          <value>${links + 1}</value>`,
      `        </condition>`,
      `      </filter>`,
      `    </link-entity>`,
    );
    nodeCount += 7;
    links++;
  }

  lines.push('    <filter type="and">');
  nodeCount++;
  while (nodeCount < targetNodes) {
    lines.push(`      <condition${entityName(nodeCount, links)} attribute="name" operator="like" value="a${nodeCount}%" />`);
    nodeCount++;
  }
  lines.push('    </filter>', '  </entity>', '</fetch>');

  return { text: lines.join('\n'), nodeCount };
}
