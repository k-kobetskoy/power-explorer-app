let lastNodeId = 0;

export function newNodeId(): string {
  lastNodeId++;
  return `node-${lastNodeId}`;
}
