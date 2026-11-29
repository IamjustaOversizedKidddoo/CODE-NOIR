'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { StatusStamp } from './StatusStamp';
import {
  ZoomIn,
  ZoomOut,
  Maximize2,
  Filter,
  Layers,
  BookOpen,
  MessageSquareCode,
  Compass,
  FileCode,
  X,
} from 'lucide-react';
import { clsx } from 'clsx';
import { layeredLayout, yarnPath } from '@/lib/graph/layered-layout';

export interface BoardNode {
  id: string;
  name: string;
  path?: string;
  type: 'ENTRY_POINT' | 'CORE_MODULE' | 'SERVICE' | 'DATABASE' | 'EXTERNAL_API' | 'FILE';
  subsystem?: string;
  importanceScore?: number;
  confidence?: string;
  plainEnglishDesc?: string;
  isCircular?: boolean;
  isOrphaned?: boolean;
  symbolCount?: number;
  /** Ignored: positions are computed by the layered layout. Kept for compatibility. */
  x?: number;
  y?: number;
}

export interface BoardEdge {
  id: string;
  source: string;
  target: string;
  relationship: string;
  confidence?: string;
  explanation?: string;
  /** How many underlying connections this edge stands for (e.g. rolled-up calls). */
  weight?: number;
}

interface CrimeSceneBoardProps {
  caseId?: string;
  nodes?: BoardNode[];
  edges?: BoardEdge[];
  onSelectNode?: (node: BoardNode) => void;
}

// Board geometry
const CARD_W = 232;
const CARD_H = 84;
const COL_GAP = 132;
const ROW_GAP = 26;
const PAD_X = 40;
const PAD_Y = 64; // room for the column labels

// Line palette (brand colours, deepened slightly so thin strokes stay legible on paper)
const INK = '#171717';
const BLUE = '#3157D5';
const YARN = '#E4573F';
const LOOP = '#8E6FD8';

const TYPE_STYLE: Record<string, { strip: string; pin: string; tint: string; label: string }> = {
  ENTRY_POINT: { strip: '#F4C542', pin: '#F4C542', tint: '#FFF8DF', label: 'ENTRY' },
  CORE_MODULE: { strip: BLUE, pin: BLUE, tint: '#FFFFFF', label: 'MODULE' },
  SERVICE: { strip: '#B8A7E8', pin: '#B8A7E8', tint: '#FFFFFF', label: 'SERVICE' },
  DATABASE: { strip: '#8ED8B0', pin: '#8ED8B0', tint: '#F3FBF6', label: 'DATA' },
  EXTERNAL_API: { strip: '#F27661', pin: '#F27661', tint: '#FFF4F2', label: 'EXTERNAL' },
  FILE: { strip: '#9A9A9A', pin: '#FFFFFF', tint: '#FFFFFF', label: 'FILE' },
};

const dirOf = (path?: string) => {
  if (!path) return '';
  const parts = path.split('/');
  parts.pop();
  // Drop the archive root folder (e.g. "repo-main/") to keep paths short.
  return parts.slice(1).join('/') || '/';
};

export const CrimeSceneBoard: React.FC<CrimeSceneBoardProps> = ({
  caseId,
  nodes = [],
  edges = [],
  onSelectNode,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [selectedNode, setSelectedNode] = useState<BoardNode | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<BoardEdge | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [beginnerView, setBeginnerView] = useState<boolean>(true);
  const [filterType, setFilterType] = useState<string>('ALL');
  const [showLegend, setShowLegend] = useState<boolean>(true);

  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  // Degree over the full graph decides what counts as "unconnected noise".
  const connected = useMemo(() => {
    const s = new Set<string>();
    for (const e of edges) {
      if (e.source !== e.target) {
        s.add(e.source);
        s.add(e.target);
      }
    }
    return s;
  }, [edges]);

  const visibleNodes = useMemo(
    () =>
      nodes.filter((n) => {
        if (beginnerView && (n.isOrphaned || !connected.has(n.id))) return false;
        return filterType === 'ALL' || n.type === filterType;
      }),
    [nodes, beginnerView, filterType, connected]
  );
  const hiddenCount = nodes.length - visibleNodes.length;

  const visibleIds = useMemo(() => new Set(visibleNodes.map((n) => n.id)), [visibleNodes]);
  const visibleEdges = useMemo(
    () => edges.filter((e) => e.source !== e.target && visibleIds.has(e.source) && visibleIds.has(e.target)),
    [edges, visibleIds]
  );

  const layout = useMemo(
    () =>
      layeredLayout(
        visibleNodes.map((n) => n.id),
        visibleEdges,
        { columnWidth: CARD_W + COL_GAP, rowHeight: CARD_H + ROW_GAP, paddingX: PAD_X, paddingY: PAD_Y }
      ),
    [visibleNodes, visibleEdges]
  );

  const degree = useMemo(() => {
    const d = new Map<string, { in: number; out: number }>();
    for (const n of visibleNodes) d.set(n.id, { in: 0, out: 0 });
    for (const e of visibleEdges) {
      d.get(e.source)!.out++;
      d.get(e.target)!.in++;
    }
    return d;
  }, [visibleNodes, visibleEdges]);

  const columnSizes = useMemo(() => {
    const sizes = Array.from({ length: layout.layerCount }, () => 0);
    layout.positions.forEach((p) => sizes[p.layer]++);
    return sizes;
  }, [layout]);

  // Precompute every curve once per layout. Each card spreads its connection points
  // along its edge (ordered by where the other end sits) so lines fan out instead of
  // all landing on one pixel.
  const drawnEdges = useMemo(() => {
    const pos = layout.positions;
    const outBy = new Map<string, BoardEdge[]>();
    const inBy = new Map<string, BoardEdge[]>();
    for (const e of visibleEdges) {
      if (!outBy.has(e.source)) outBy.set(e.source, []);
      if (!inBy.has(e.target)) inBy.set(e.target, []);
      outBy.get(e.source)!.push(e);
      inBy.get(e.target)!.push(e);
    }
    const port = new Map<string, number>(); // `${edgeId}:out|in` -> y offset within card
    const assign = (groups: Map<string, BoardEdge[]>, side: 'out' | 'in') => {
      groups.forEach((list) => {
        const otherY = (e: BoardEdge) => pos.get(side === 'out' ? e.target : e.source)!.y;
        list.sort((p, q) => otherY(p) - otherY(q));
        const n = list.length;
        const span = CARD_H - 28; // keep clear of the corners
        list.forEach((e, i) => port.set(`${e.id}:${side}`, 14 + (n === 1 ? span / 2 : (span * i) / (n - 1))));
      });
    };
    assign(outBy, 'out');
    assign(inBy, 'in');

    return visibleEdges.map((e) => {
      const a = pos.get(e.source)!;
      const b = pos.get(e.target)!;
      const isBackEdge = b.layer <= a.layer;
      const from = { x: a.x + CARD_W, y: a.y + port.get(`${e.id}:out`)! };
      const to = { x: b.x, y: b.y + port.get(`${e.id}:in`)! };
      const { d, mid } = yarnPath(from, to, isBackEdge, CARD_H / 2 + 22);
      return { edge: e, d, mid, from, to, isBackEdge };
    });
  }, [visibleEdges, layout]);

  // Focus = what the user is pointing at (hover wins over selection).
  const focusId = hoveredNodeId ?? selectedNode?.id ?? null;
  const focusEdgeId = hoveredEdgeId ?? selectedEdge?.id ?? null;
  const { litEdges, litNodes } = useMemo(() => {
    const le = new Set<string>();
    const ln = new Set<string>();
    if (focusId) {
      ln.add(focusId);
      for (const e of visibleEdges) {
        if (e.source === focusId || e.target === focusId) {
          le.add(e.id);
          ln.add(e.source);
          ln.add(e.target);
        }
      }
    } else if (focusEdgeId) {
      const e = visibleEdges.find((x) => x.id === focusEdgeId);
      if (e) {
        le.add(e.id);
        ln.add(e.source);
        ln.add(e.target);
      }
    }
    return { litEdges: le, litNodes: ln };
  }, [focusId, focusEdgeId, visibleEdges]);
  const hasFocus = litNodes.size > 0;

  const fitZoom = useCallback(() => {
    const el = viewportRef.current;
    if (!el || !layout.width) return 1;
    return Math.max(0.3, Math.round(Math.min(1.25, (el.clientWidth - 24) / layout.width) * 100) / 100);
  }, [layout.width]);
  const fitToView = useCallback(() => setZoom(fitZoom()), [fitZoom]);

  // Open at a readable size: fit small boards, but never shrink cards below ~70%.
  useEffect(() => {
    setZoom(Math.min(1, Math.max(0.7, fitZoom())));
  }, [fitZoom]);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setSelectedNode(null);
        setSelectedEdge(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleNodeClick = (node: BoardNode) => {
    setSelectedNode((prev) => (prev?.id === node.id ? null : node));
    setSelectedEdge(null);
    if (onSelectNode) onSelectNode(node);
  };

  if (nodes.length === 0) {
    return (
      <div className="bg-[#FFFFFF] border-4 border-[#171717] shadow-[8px_8px_0px_#171717] p-12 text-center space-y-4 font-mono">
        <div className="w-12 h-12 bg-[#F4C542] border-2 border-[#171717] flex items-center justify-center mx-auto shadow-[3px_3px_0px_#171717]">
          <Layers className="w-6 h-6 text-[#171717]" />
        </div>
        <h3 className="text-base font-black uppercase text-[#171717]">The pinboard is waiting for evidence</h3>
        <p className="text-xs text-[#4A4A4A] max-w-md mx-auto">
          No indexed files in this case yet. Upload a codebase to reconstruct the architecture graph.
        </p>
      </div>
    );
  }

  const edgeColor = (rel: string, isBack: boolean) => (isBack ? LOOP : rel === 'IMPORTS' ? BLUE : INK);
  const markerFor = (color: string) =>
    color === YARN ? 'url(#arrow-yarn)' : color === BLUE ? 'url(#arrow-blue)' : color === LOOP ? 'url(#arrow-loop)' : 'url(#arrow-ink)';

  const selectedEdgeView = selectedEdge
    ? {
        from: nodeById.get(selectedEdge.source),
        to: nodeById.get(selectedEdge.target),
      }
    : null;

  return (
    <div className="bg-[#FFFFFF] border-4 border-[#171717] shadow-[8px_8px_0px_#171717] flex flex-col font-mono text-[#171717]">
      {/* Toolbar */}
      <div className="border-b-[3px] border-[#171717] bg-[#F5F1E8] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <Layers className="w-4 h-4 text-[#3157D5]" aria-hidden />
          <span className="text-xs font-black tracking-widest">
            EVIDENCE BOARD
            <span className="ml-2 font-bold text-[#4A4A4A] tabular-nums">
              {visibleNodes.length} files · {visibleEdges.length} links
            </span>
          </span>

          <div role="group" aria-label="View mode" className="flex border-2 border-[#171717] shadow-[2px_2px_0_#171717]">
            {[
              { on: true, label: 'Connected only' },
              { on: false, label: 'All files' },
            ].map((opt) => (
              <button
                key={opt.label}
                type="button"
                aria-pressed={beginnerView === opt.on}
                onClick={() => setBeginnerView(opt.on)}
                className={clsx(
                  'text-[10px] font-black px-2.5 py-1 transition-colors duration-200',
                  beginnerView === opt.on ? 'bg-[#171717] text-white' : 'bg-white text-[#171717] hover:bg-[#F5F1E8]'
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {hiddenCount > 0 && (
            <span className="text-[10px] text-[#6B6B6B] tabular-nums">{hiddenCount} hidden</span>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            aria-expanded={showLegend}
            onClick={() => setShowLegend(!showLegend)}
            className="text-[10px] font-black bg-white border-2 border-[#171717] px-2 py-1 hover:bg-[#F5F1E8] transition-colors"
          >
            Legend
          </button>

          <label className="flex items-center gap-1.5 text-xs bg-white border-2 border-[#171717] px-2 py-1 shadow-[2px_2px_0px_#171717]">
            <Filter className="w-3.5 h-3.5 text-[#3157D5]" aria-hidden />
            <span className="sr-only">Filter nodes</span>
            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              className="bg-transparent font-bold text-xs focus:outline-none"
            >
              <option value="ALL">All nodes</option>
              <option value="ENTRY_POINT">Entry points</option>
              <option value="CORE_MODULE">Modules</option>
            </select>
          </label>

          <div className="flex items-center gap-0.5 bg-white border-2 border-[#171717] p-0.5 shadow-[2px_2px_0px_#171717]">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.3, +(z - 0.1).toFixed(2)))}
              className="p-1 hover:bg-[#F5F1E8]"
              aria-label="Zoom out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="text-[11px] font-bold px-1 text-[#4A4A4A] tabular-nums w-10 text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.5, +(z + 0.1).toFixed(2)))}
              className="p-1 hover:bg-[#F5F1E8]"
              aria-label="Zoom in"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={fitToView}
              className="p-1 hover:bg-[#F5F1E8] border-l border-[#D6D0C4]"
              aria-label="Fit board to width"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Legend: real line samples instead of emoji */}
      {showLegend && (
        <div className="bg-[#FFFBEF] border-b-2 border-[#171717] px-4 py-2.5 text-[10px] flex flex-wrap items-center gap-x-5 gap-y-2">
          {[
            { color: INK, dash: undefined, label: 'calls' },
            { color: BLUE, dash: '6 4', label: 'imports' },
            { color: LOOP, dash: '2 4', label: 'loops back (cycle)' },
            { color: YARN, dash: undefined, label: 'selected trail', wide: true },
          ].map((s) => (
            <span key={s.label} className="flex items-center gap-1.5">
              <svg width="34" height="10" aria-hidden>
                <line
                  x1="1"
                  y1="5"
                  x2="33"
                  y2="5"
                  stroke={s.color}
                  strokeWidth={s.wide ? 3 : 1.75}
                  strokeDasharray={s.dash}
                  strokeLinecap="round"
                />
              </svg>
              {s.label}
            </span>
          ))}
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full border-2 border-[#171717] bg-[#F4C542]" /> entry point
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full border-2 border-[#171717] bg-[#3157D5]" /> module
          </span>
          <span className="text-[#6B6B6B]">Thicker line = more calls. Hover a file to trace it.</span>
        </div>
      )}

      {/* Canvas */}
      <div
        ref={viewportRef}
        className="evidence-board-surface relative h-[70vh] min-h-[420px] overflow-auto"
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            setSelectedNode(null);
            setSelectedEdge(null);
          }
        }}
      >
        <div style={{ width: layout.width * zoom, height: layout.height * zoom }} className="relative">
          <div
            style={{ width: layout.width, height: layout.height, transform: `scale(${zoom})`, transformOrigin: '0 0' }}
            className="absolute left-0 top-0 transition-transform duration-200 ease-out"
          >
            {/* Column labels */}
            {columnSizes.map((count, l) => (
              <div
                key={l}
                style={{ left: PAD_X + l * (CARD_W + COL_GAP), top: 20, width: CARD_W }}
                className="absolute flex items-baseline justify-between border-b-2 border-dashed border-[#171717]/30 pb-1"
              >
                <span className="text-[10px] font-black tracking-widest text-[#171717]">
                  LEVEL {String(l).padStart(2, '0')}
                  {l === 0 && <span className="ml-1.5 text-[#3157D5]">· starts here</span>}
                </span>
                <span className="text-[10px] text-[#6B6B6B] tabular-nums">{count}</span>
              </div>
            ))}

            {/* Connection lines */}
            <svg
              width={layout.width}
              height={layout.height}
              className="absolute inset-0 overflow-visible"
              aria-hidden
            >
              <defs>
                {[
                  ['arrow-ink', INK],
                  ['arrow-blue', BLUE],
                  ['arrow-yarn', YARN],
                  ['arrow-loop', LOOP],
                ].map(([id, color]) => (
                  <marker
                    key={id}
                    id={id}
                    viewBox="0 0 10 10"
                    refX="9"
                    refY="5"
                    markerWidth="9"
                    markerHeight="9"
                    markerUnits="userSpaceOnUse"
                    orient="auto"
                  >
                    <path d="M 0 0.5 L 10 5 L 0 9.5 L 2.5 5 z" fill={color} />
                  </marker>
                ))}
              </defs>

              {/* Resting lines first, lit trail on top */}
              {[false, true].map((litPass) =>
                drawnEdges.map(({ edge, d, isBackEdge }) => {
                  const lit = litEdges.has(edge.id);
                  if (lit !== litPass) return null;
                  const base = edgeColor(edge.relationship, isBackEdge);
                  const color = lit ? YARN : base;
                  const width = Math.min(1.25 + Math.log2(edge.weight || 1) * 0.9, 5) + (lit ? 1.25 : 0);
                  const dash = lit
                    ? undefined
                    : isBackEdge
                    ? '2 4'
                    : edge.relationship === 'IMPORTS'
                    ? '6 4'
                    : undefined;
                  return (
                    <path
                      key={(litPass ? 'lit-' : '') + edge.id}
                      d={d}
                      fill="none"
                      stroke={color}
                      strokeWidth={width}
                      strokeLinecap="round"
                      strokeDasharray={dash}
                      markerEnd={markerFor(color)}
                      className={clsx('transition-opacity duration-200', lit && 'yarn-flow')}
                      style={{ opacity: lit ? 1 : hasFocus ? 0.07 : 0.32 }}
                    />
                  );
                })
              )}

              {/* Pins where a lit trail meets a card */}
              {drawnEdges
                .filter(({ edge }) => litEdges.has(edge.id))
                .flatMap(({ edge, from, to }) => [
                  <circle key={edge.id + '-a'} cx={from.x} cy={from.y} r="3.5" fill="#FFFFFF" stroke={INK} strokeWidth="1.5" />,
                  <circle key={edge.id + '-b'} cx={to.x} cy={to.y} r="3.5" fill={YARN} stroke={INK} strokeWidth="1.5" />,
                ])}

              {/* Wide invisible hit areas so thin lines are easy to hover and click */}
              {drawnEdges.map(({ edge, d }) => (
                <path
                  key={'hit-' + edge.id}
                  d={d}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={12}
                  className="cursor-pointer"
                  style={{ pointerEvents: 'stroke' }}
                  onMouseEnter={() => setHoveredEdgeId(edge.id)}
                  onMouseLeave={() => setHoveredEdgeId(null)}
                  onClick={() => {
                    setSelectedEdge(edge);
                    setSelectedNode(null);
                  }}
                />
              ))}
            </svg>

            {/* Label for the hovered / selected line */}
            {(() => {
              const id = hoveredEdgeId ?? selectedEdge?.id;
              const hit = id ? drawnEdges.find((x) => x.edge.id === id) : undefined;
              if (!hit) return null;
              return (
                <div
                  style={{ left: hit.mid.x, top: hit.mid.y }}
                  className="absolute z-20 -translate-x-1/2 -translate-y-1/2 pointer-events-none bg-[#171717] text-white text-[10px] font-bold px-2 py-0.5 whitespace-nowrap shadow-[2px_2px_0_#E4573F]"
                >
                  {hit.edge.relationship.toLowerCase()}
                  {(hit.edge.weight || 1) > 1 && <span className="tabular-nums"> ×{hit.edge.weight}</span>}
                </div>
              );
            })()}

            {/* File cards */}
            {visibleNodes.map((node) => {
              const pos = layout.positions.get(node.id)!;
              const style = TYPE_STYLE[node.type] || TYPE_STYLE.FILE;
              const isSelected = selectedNode?.id === node.id;
              const dimmed = hasFocus && !litNodes.has(node.id);
              const deg = degree.get(node.id)!;
              return (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => handleNodeClick(node)}
                  onMouseEnter={() => setHoveredNodeId(node.id)}
                  onMouseLeave={() => setHoveredNodeId(null)}
                  onFocus={() => setHoveredNodeId(node.id)}
                  onBlur={() => setHoveredNodeId(null)}
                  aria-pressed={isSelected}
                  aria-label={`${node.name}, ${style.label.toLowerCase()}, ${deg.in} incoming and ${deg.out} outgoing links`}
                  style={{
                    left: pos.x,
                    top: pos.y,
                    width: CARD_W,
                    height: CARD_H,
                    background: style.tint,
                    opacity: dimmed ? 0.35 : 1,
                  }}
                  className={clsx(
                    'group absolute z-10 text-left border-2 border-[#171717] overflow-visible',
                    'transition-[transform,box-shadow,opacity] duration-200 ease-out',
                    'shadow-[3px_3px_0_#171717] hover:-translate-y-0.5 hover:shadow-[5px_6px_0_#171717] active:translate-y-px active:shadow-[1px_1px_0_#171717]',
                    'focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#3157D5]',
                    isSelected && 'ring-[3px] ring-[#F4C542] ring-offset-2 ring-offset-[#FAF8F5] shadow-[5px_6px_0_#171717]'
                  )}
                >
                  {/* Pushpin */}
                  <span
                    aria-hidden
                    style={{ background: style.pin }}
                    className="absolute -top-[7px] left-6 w-3.5 h-3.5 rounded-full border-2 border-[#171717] shadow-[1px_1px_0_#171717]"
                  />
                  {/* Type strip */}
                  <span aria-hidden style={{ background: node.isCircular ? '#F27661' : style.strip }} className="absolute inset-y-0 left-0 w-1.5" />

                  <span className="flex h-full flex-col justify-between pl-4 pr-3 py-2">
                    <span className="flex items-center justify-between text-[9px] font-black tracking-wider text-[#4A4A4A]">
                      <span>{node.isCircular ? 'CYCLE' : style.label}</span>
                      <span className="tabular-nums font-bold text-[#6B6B6B]" title="incoming · outgoing links">
                        ←{deg.in} · {deg.out}→
                      </span>
                    </span>
                    <span className="block truncate text-[13px] font-bold leading-tight text-[#171717]">{node.name}</span>
                    <span className="flex items-center justify-between gap-2 text-[10px] text-[#6B6B6B]">
                      <span className="truncate">{dirOf(node.path)}</span>
                      {!!node.symbolCount && (
                        <span className="shrink-0 tabular-nums">{node.symbolCount} sym</span>
                      )}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Connection panel */}
      {selectedEdge && selectedEdgeView && (
        <div className="bg-[#FFF4F2] border-t-[3px] border-[#E4573F] px-4 py-3 text-xs flex items-start justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <strong className="text-[#E4573F] font-black block text-[10px] tracking-widest">
              CONNECTION · {selectedEdge.relationship}
              {(selectedEdge.weight || 1) > 1 && ` · ${selectedEdge.weight} links`}
            </strong>
            <p className="text-[#171717] truncate">
              <span className="font-bold">{selectedEdgeView.from?.name}</span>
              <span className="text-[#6B6B6B]"> {selectedEdge.relationship === 'IMPORTS' ? 'imports' : 'calls into'} </span>
              <span className="font-bold">{selectedEdgeView.to?.name}</span>
            </p>
            {selectedEdge.explanation && <p className="text-[#4A4A4A]">{selectedEdge.explanation}</p>}
          </div>
          <button
            type="button"
            onClick={() => setSelectedEdge(null)}
            className="p-1 text-[#4A4A4A] hover:text-[#171717]"
            aria-label="Close connection details"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Selected file panel */}
      {selectedNode && (
        <div className="border-t-[3px] border-[#171717] bg-[#F5F1E8] p-4">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <StatusStamp status={selectedNode.confidence || 'CONFIRMED'} size="sm" />
                <span className="text-sm font-black text-[#171717]">{selectedNode.name}</span>
                <span className="text-[10px] text-[#3157D5] font-bold truncate">{selectedNode.path || 'Root'}</span>
              </div>
              <p className="text-xs text-[#4A4A4A] font-sans">
                {selectedNode.plainEnglishDesc ||
                  `${degree.get(selectedNode.id)?.in ?? 0} files lead here and it reaches ${
                    degree.get(selectedNode.id)?.out ?? 0
                  } others. The red trail on the board shows each one.`}
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {caseId && (
                <>
                  <Link
                    href={`/cases/${caseId}/learn${selectedNode.path ? '?file=' + encodeURIComponent(selectedNode.path) : ''}`}
                    className="bg-[#3157D5] hover:bg-[#2545B8] text-white text-[10px] font-black px-3 py-1.5 border-2 border-[#171717] shadow-[2px_2px_0px_#171717] transition active:translate-y-px flex items-center gap-1"
                  >
                    <BookOpen className="w-3.5 h-3.5" /> Learn
                  </Link>
                  <Link
                    href={`/cases/${caseId}/interrogate${selectedNode.path ? '?file=' + encodeURIComponent(selectedNode.path) : ''}`}
                    className="bg-[#F4C542] hover:bg-[#e0b236] text-[#171717] text-[10px] font-black px-3 py-1.5 border-2 border-[#171717] shadow-[2px_2px_0px_#171717] transition active:translate-y-px flex items-center gap-1"
                  >
                    <MessageSquareCode className="w-3.5 h-3.5" /> Ask
                  </Link>
                  <Link
                    href={`/cases/${caseId}/investigate${selectedNode.path ? '?file=' + encodeURIComponent(selectedNode.path) : ''}`}
                    className="bg-[#F27661] hover:bg-[#E4573F] text-white text-[10px] font-black px-3 py-1.5 border-2 border-[#171717] shadow-[2px_2px_0px_#171717] transition active:translate-y-px flex items-center gap-1"
                  >
                    <Compass className="w-3.5 h-3.5" /> Investigate
                  </Link>
                  <Link
                    href={`/cases/${caseId}/evidence${selectedNode.path ? '?file=' + encodeURIComponent(selectedNode.path) : ''}`}
                    className="bg-white hover:bg-[#FAF8F5] text-[#171717] text-[10px] font-black px-3 py-1.5 border-2 border-[#171717] transition active:translate-y-px flex items-center gap-1"
                  >
                    <FileCode className="w-3.5 h-3.5" /> Source
                  </Link>
                </>
              )}
              <button
                type="button"
                onClick={() => setSelectedNode(null)}
                className="p-1.5 text-[#4A4A4A] hover:text-[#171717]"
                aria-label="Close file details"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
