/**
 * Test data: a FetchXML query with roughly `targetNodes` nodes, written in the canonical child order
 * the tree produces (order, attribute, link-entity, filter), so a round trip must return it unchanged.
 */
export function generateFetchXml(targetNodes: number): { text: string, nodeCount: number } {
  const lines: string[] = ['<fetch top="50">', '  <entity name="account">'];
  let nodeCount = 2;
  let i = 0;

  // Each link-entity block adds 7 nodes: link-entity, 2 attributes, filter, condition, 2 values.
  while (nodeCount + 7 <= targetNodes - 2) {
    lines.push(
      `    <link-entity name="contact" from="parentcustomerid" to="accountid" alias="c${i}">`,
      `      <attribute name="fullname" />`,
      `      <attribute name="emailaddress1" alias="mail${i}" />`,
      `      <filter type="or">`,
      `        <condition attribute="statecode" operator="in">`,
      `          <value>${i}</value>`,
      `          <value>${i + 1}</value>`,
      `        </condition>`,
      `      </filter>`,
      `    </link-entity>`,
    );
    nodeCount += 7;
    i++;
  }

  lines.push('    <filter type="and">');
  nodeCount++;
  while (nodeCount < targetNodes) {
    lines.push(`      <condition attribute="name" operator="like" value="a${nodeCount}%" />`);
    nodeCount++;
  }
  lines.push('    </filter>', '  </entity>', '</fetch>');

  return { text: lines.join('\n'), nodeCount };
}
