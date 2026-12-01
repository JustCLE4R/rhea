import type * as Dagre from '@dagrejs/dagre';
import { nodeSize, type SchemaLayout, type SchemaModel } from './logic';

/**
 * dagre adapter. The dagre module is passed in (the UI loads it with `await import('@dagrejs/dagre')`
 * on first use) so it never lands in the tool's initial chunk, and tests can pass the real module.
 */
type DagreModule = typeof Dagre;

export type LayoutDirection = 'LR' | 'TB';

export function layoutSchema(dagre: DagreModule, model: SchemaModel, direction: LayoutDirection = 'LR'): SchemaLayout {
  const graph = new dagre.graphlib.Graph({ multigraph: true });
  graph.setGraph({ rankdir: direction, nodesep: 40, ranksep: 90, edgesep: 20, marginx: 0, marginy: 0 });
  graph.setDefaultEdgeLabel(() => ({}));
  for (const table of model.tables) {
    const { width, height } = nodeSize(table);
    graph.setNode(table.name, { width, height });
  }
  for (const relation of model.relations) {
    if (!graph.hasNode(relation.from) || !graph.hasNode(relation.to)) continue;
    graph.setEdge(relation.from, relation.to, {}, relation.id);
  }
  dagre.layout(graph);

  const nodes = model.tables.map((table) => {
    const node = graph.node(table.name) as { x: number; y: number; width: number; height: number };
    return { name: table.name, x: node.x - node.width / 2, y: node.y - node.height / 2, width: node.width, height: node.height };
  });
  const edges = model.relations
    .filter((r) => graph.hasNode(r.from) && graph.hasNode(r.to))
    .map((relation) => {
      const edge = graph.edge({ v: relation.from, w: relation.to, name: relation.id }) as { points?: { x: number; y: number }[] } | undefined;
      return { id: relation.id, points: edge?.points ?? [] };
    });
  const graphLabel = graph.graph() as { width?: number; height?: number };
  return { nodes, edges, width: graphLabel.width ?? 0, height: graphLabel.height ?? 0 };
}
