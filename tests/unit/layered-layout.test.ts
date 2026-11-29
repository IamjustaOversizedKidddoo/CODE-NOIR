import { describe, it, expect } from 'vitest';
import { layeredLayout, yarnPath } from '@/lib/graph/layered-layout';

const opts = { columnWidth: 100, rowHeight: 50 };

describe('layeredLayout', () => {
  it('places nodes in columns by dependency depth', () => {
    const { positions, layerCount } = layeredLayout(
      ['a', 'b', 'c', 'd'],
      [
        { source: 'a', target: 'b' },
        { source: 'b', target: 'c' },
        { source: 'a', target: 'c' },
      ],
      opts
    );
    expect(layerCount).toBe(3);
    expect(positions.get('a')!.layer).toBe(0);
    expect(positions.get('b')!.layer).toBe(1);
    expect(positions.get('c')!.layer).toBe(2); // longest path, not shortest
    expect(positions.get('d')!.layer).toBe(0); // isolated node
    expect(positions.get('c')!.x).toBe(200);
  });

  it('terminates on cycles and still places every node', () => {
    const { positions } = layeredLayout(
      ['a', 'b', 'c'],
      [
        { source: 'a', target: 'b' },
        { source: 'b', target: 'c' },
        { source: 'c', target: 'b' },
      ],
      opts
    );
    expect(positions.size).toBe(3);
    expect(positions.get('a')!.layer).toBe(0);
  });

  it('orders a column to follow its parents and avoid crossings', () => {
    // p1 -> c1, p2 -> c2, but children are given in the "wrong" order.
    const { positions } = layeredLayout(
      ['p1', 'p2', 'c2', 'c1'],
      [
        { source: 'p1', target: 'c1' },
        { source: 'p2', target: 'c2' },
      ],
      opts
    );
    expect(positions.get('c1')!.row).toBe(positions.get('p1')!.row);
    expect(positions.get('c2')!.row).toBe(positions.get('p2')!.row);
  });

  it('ignores self-loops and edges to unknown nodes', () => {
    const { positions, layerCount } = layeredLayout(
      ['a'],
      [
        { source: 'a', target: 'a' },
        { source: 'a', target: 'ghost' },
      ],
      opts
    );
    expect(layerCount).toBe(1);
    expect(positions.get('a')!.layer).toBe(0);
  });
});

describe('yarnPath', () => {
  it('draws a forward curve whose midpoint sits between the ends', () => {
    const { d, mid } = yarnPath({ x: 0, y: 0 }, { x: 200, y: 100 }, false);
    expect(d.startsWith('M 0 0 C')).toBe(true);
    expect(mid).toEqual({ x: 100, y: 50 });
  });

  it('routes back edges below both endpoints', () => {
    const { mid } = yarnPath({ x: 200, y: 40 }, { x: 0, y: 40 }, true, 60);
    expect(mid.y).toBeGreaterThan(40);
  });
});
