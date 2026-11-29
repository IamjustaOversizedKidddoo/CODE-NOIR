/**
 * Layered (left-to-right) graph layout for evidence boards and flow diagrams.
 *
 * Nodes go into columns by dependency depth (sources on the left), then each
 * column is reordered by the average position of its neighbours (barycenter
 * sweeps) so connecting lines cross as little as possible. Cycles are tolerated:
 * edges that point backwards or within a column are reported as `isBackEdge`.
 */

export interface LayoutEdgeInput {
  source: string;
  target: string;
}

export interface LayoutOptions {
  columnWidth: number;
  rowHeight: number;
  paddingX?: number;
  paddingY?: number;
  /** Down/up barycenter sweeps; more sweeps = fewer crossings, more CPU. */
  sweeps?: number;
}

export interface LayoutResult {
  positions: Map<string, { x: number; y: number; layer: number; row: number }>;
  layerCount: number;
  width: number;
  height: number;
}

export function layeredLayout(
  nodeIds: string[],
  edges: LayoutEdgeInput[],
  options: LayoutOptions
): LayoutResult {
  const { columnWidth, rowHeight, paddingX = 0, paddingY = 0, sweeps = 4 } = options;
  const ids = new Set(nodeIds);
  const outgoing = new Map<string, string[]>();
  const incoming = new Map<string, string[]>();
  for (const id of nodeIds) {
    outgoing.set(id, []);
    incoming.set(id, []);
  }
  for (const e of edges) {
    if (!ids.has(e.source) || !ids.has(e.target) || e.source === e.target) continue;
    outgoing.get(e.source)!.push(e.target);
    incoming.get(e.target)!.push(e.source);
  }

  // 1. Longest-path layering via Kahn's algorithm. Nodes left over afterwards sit on
  //    cycles; they are placed one column right of their deepest already-placed parent.
  const layer = new Map<string, number>();
  const indegree = new Map(nodeIds.map((id) => [id, incoming.get(id)!.length]));
  const queue = nodeIds.filter((id) => indegree.get(id) === 0);
  for (const id of queue) layer.set(id, 0);
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    for (const next of outgoing.get(id)!) {
      layer.set(next, Math.max(layer.get(next) ?? 0, layer.get(id)! + 1));
      const d = indegree.get(next)! - 1;
      indegree.set(next, d);
      if (d === 0) queue.push(next);
    }
  }
  for (const id of nodeIds) {
    if (layer.has(id)) continue;
    const parents = incoming.get(id)!.filter((p) => layer.has(p));
    layer.set(id, parents.length ? Math.max(...parents.map((p) => layer.get(p)!)) + 1 : 0);
  }

  const layerCount = nodeIds.length ? Math.max(...nodeIds.map((id) => layer.get(id)!)) + 1 : 0;
  const columns: string[][] = Array.from({ length: layerCount }, () => []);
  for (const id of nodeIds) columns[layer.get(id)!].push(id);

  // 2. Barycenter sweeps to reduce crossings.
  const order = new Map<string, number>();
  const reindex = () => columns.forEach((col) => col.forEach((id, i) => order.set(id, i)));
  reindex();
  const sortByNeighbours = (col: string[], neighbours: Map<string, string[]>) => {
    const score = new Map<string, number>();
    for (const id of col) {
      const ns = neighbours.get(id)!.filter((n) => order.has(n));
      score.set(id, ns.length ? ns.reduce((s, n) => s + order.get(n)!, 0) / ns.length : order.get(id)!);
    }
    col.sort((a, b) => score.get(a)! - score.get(b)!);
  };
  for (let s = 0; s < sweeps; s++) {
    for (let l = 1; l < layerCount; l++) sortByNeighbours(columns[l], incoming);
    reindex();
    for (let l = layerCount - 2; l >= 0; l--) sortByNeighbours(columns[l], outgoing);
    reindex();
  }

  // 3. Coordinates.
  const positions: LayoutResult['positions'] = new Map();
  let maxRows = 0;
  columns.forEach((col, l) => {
    maxRows = Math.max(maxRows, col.length);
    col.forEach((id, row) => {
      positions.set(id, { x: paddingX + l * columnWidth, y: paddingY + row * rowHeight, layer: l, row });
    });
  });

  return {
    positions,
    layerCount,
    width: paddingX * 2 + Math.max(layerCount, 1) * columnWidth,
    height: paddingY * 2 + Math.max(maxRows, 1) * rowHeight,
  };
}

/**
 * Smooth cubic "yarn" curve from the right edge of one box to the left edge of
 * another. Back edges (target at or left of source) loop below both boxes so
 * they never cut through the cards in between.
 */
export function yarnPath(
  from: { x: number; y: number },
  to: { x: number; y: number },
  isBackEdge: boolean,
  loopDepth = 70
): { d: string; mid: { x: number; y: number } } {
  let c1: { x: number; y: number };
  let c2: { x: number; y: number };
  if (!isBackEdge) {
    const dx = Math.max(40, (to.x - from.x) * 0.5);
    c1 = { x: from.x + dx, y: from.y };
    c2 = { x: to.x - dx, y: to.y };
  } else {
    const sag = Math.max(from.y, to.y) + loopDepth;
    c1 = { x: from.x + 90, y: sag };
    c2 = { x: to.x - 90, y: sag };
  }
  // Point on the cubic at t = 0.5, used to anchor labels.
  const mid = {
    x: (from.x + 3 * c1.x + 3 * c2.x + to.x) / 8,
    y: (from.y + 3 * c1.y + 3 * c2.y + to.y) / 8,
  };
  return {
    d: `M ${from.x} ${from.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${to.x} ${to.y}`,
    mid,
  };
}
