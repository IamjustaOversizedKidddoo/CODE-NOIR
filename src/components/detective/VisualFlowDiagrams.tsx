'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  generateArchitectureFlowDiagram,
  generateInstallationFlowDiagram,
} from '@/lib/investigation/generators/flow-diagram-generator';
import { VisualFlowDiagram, VisualFlowNode } from '@/lib/investigation/types';
import { layeredLayout, yarnPath } from '@/lib/graph/layered-layout';
import {
  Network,
  Terminal,
  Play,
  AlertTriangle,
  Copy,
  Check,
  Cpu,
  Database,
  Globe,
  Code2,
  X,
} from 'lucide-react';
import { clsx } from 'clsx';

interface VisualFlowDiagramsProps {
  caseId: string;
  project: any;
}

// Architecture diagram geometry
const NODE_W = 196;
const NODE_H = 128;
const COL_GAP = 92;
const ROW_GAP = 34;
const PAD = 24;

const INK = '#171717';
const YARN = '#E4573F';

const TYPE_ACCENT: Record<string, { bg: string; fg: string }> = {
  ENTRY_POINT: { bg: '#F4C542', fg: '#171717' },
  FRONTEND: { bg: '#8ED8B0', fg: '#171717' },
  API: { bg: '#B8A7E8', fg: '#171717' },
  SERVICE: { bg: '#3157D5', fg: '#FFFFFF' },
  BACKEND: { bg: '#3157D5', fg: '#FFFFFF' },
  DATABASE_NODE: { bg: '#8ED8B0', fg: '#171717' },
  DATABASE: { bg: '#8ED8B0', fg: '#171717' },
  INSTALLATION: { bg: '#3157D5', fg: '#FFFFFF' },
  EXECUTION: { bg: '#3157D5', fg: '#FFFFFF' },
  PREREQUISITE: { bg: '#F4C542', fg: '#171717' },
  CONFIGURATION: { bg: '#F4C542', fg: '#171717' },
};
const accentFor = (type: string, status?: string) => {
  if (status === 'DISCREPANCY') return { bg: '#F27661', fg: '#FFFFFF' };
  if (status === 'UNDOCUMENTED') return { bg: '#EDEAE3', fg: '#4A4A4A' };
  return TYPE_ACCENT[type] || { bg: '#FFFFFF', fg: '#171717' };
};

const humanize = (s: string) => s.replace(/_NODE$/, '').replace(/_/g, ' ').toLowerCase();

const NodeIcon: React.FC<{ type: string; className?: string }> = ({ type, className = 'w-4 h-4' }) => {
  switch (type) {
    case 'ENTRY_POINT':
      return <Play className={className} aria-hidden />;
    case 'FRONTEND':
      return <Globe className={className} aria-hidden />;
    case 'API':
      return <Network className={className} aria-hidden />;
    case 'SERVICE':
    case 'BACKEND':
      return <Cpu className={className} aria-hidden />;
    case 'DATABASE_NODE':
    case 'DATABASE':
      return <Database className={className} aria-hidden />;
    case 'INSTALLATION':
    case 'EXECUTION':
      return <Terminal className={className} aria-hidden />;
    default:
      return <Code2 className={className} aria-hidden />;
  }
};

export const VisualFlowDiagrams: React.FC<VisualFlowDiagramsProps> = ({ caseId, project }) => {
  const [activeTab, setActiveTab] = useState<'ARCHITECTURE' | 'INSTALLATION'>('ARCHITECTURE');
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);
  const [selectedNode, setSelectedNode] = useState<VisualFlowNode | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [moreRight, setMoreRight] = useState(false);
  const [moreLeft, setMoreLeft] = useState(false);

  const { archDiagram, installDiagram } = useMemo(() => {
    const parse = (v: any, fallback: any) => {
      if (!v) return fallback;
      if (typeof v !== 'string') return v;
      try {
        return JSON.parse(v);
      } catch {
        return fallback;
      }
    };
    const payload = {
      name: project?.name || 'Repository Case',
      primaryLang: project?.primaryLang || 'TypeScript',
      files: project?.files || [],
      symbols: project?.symbols || [],
      dependencies: project?.dependencies || [],
      entryPoints: parse(project?.entryPoints, []),
      endpoints: parse(project?.endpointsJson, []),
      envVars: parse(project?.envVarsJson, []),
      dbEvidence: parse(project?.dbEvidenceJson, []),
      techProfile: parse(project?.techStack, {}),
      brain: parse(project?.brainJson, {}),
    };
    return {
      archDiagram: generateArchitectureFlowDiagram(caseId, payload) as VisualFlowDiagram,
      installDiagram: generateInstallationFlowDiagram(caseId, payload) as VisualFlowDiagram,
    };
  }, [caseId, project]);

  const activeDiagram = activeTab === 'ARCHITECTURE' ? archDiagram : installDiagram;

  // Architecture layout + curves
  const arch = useMemo(() => {
    const ids = archDiagram.nodes.map((n) => n.id);
    const edges = archDiagram.edges.filter((e) => ids.includes(e.source) && ids.includes(e.target) && e.source !== e.target);
    const layout = layeredLayout(ids, edges, {
      columnWidth: NODE_W + COL_GAP,
      rowHeight: NODE_H + ROW_GAP,
      paddingX: PAD,
      paddingY: PAD,
    });
    const curves = edges.map((e) => {
      const a = layout.positions.get(e.source)!;
      const b = layout.positions.get(e.target)!;
      const isBack = b.layer <= a.layer;
      const { d, mid } = yarnPath(
        { x: a.x + NODE_W, y: a.y + NODE_H / 2 },
        { x: b.x, y: b.y + NODE_H / 2 },
        isBack,
        NODE_H / 2 + 26
      );
      return { edge: e, d, mid, isBack };
    });
    return { layout, curves, edges };
  }, [archDiagram]);

  // Fade the edges of the diagram only while there is more of it to scroll to.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const update = () => {
      setMoreLeft(el.scrollLeft > 4);
      setMoreRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', update);
      ro.disconnect();
    };
  }, [activeTab, arch.layout.width]);

  const focusId = hoveredId ?? selectedNode?.id ?? null;
  const isLit = (e: { source: string; target: string }) => !!focusId && (e.source === focusId || e.target === focusId);
  const neighbourIds = useMemo(() => {
    const s = new Set<string>();
    if (!focusId) return s;
    s.add(focusId);
    for (const e of arch.edges) {
      if (e.source === focusId || e.target === focusId) {
        s.add(e.source);
        s.add(e.target);
      }
    }
    return s;
  }, [focusId, arch.edges]);
  const titleOf = (id: string) => archDiagram.nodes.find((n) => n.id === id)?.title || id.replace('node-', '');

  const handleCopyCommand = (cmd: string) => {
    navigator.clipboard.writeText(cmd);
    setCopiedCmd(cmd);
    setTimeout(() => setCopiedCmd(null), 2000);
  };

  const tabClass = (on: boolean, onColor: string) =>
    clsx(
      'font-mono text-xs font-black px-4 py-2 border-2 border-[#171717] flex items-center gap-2',
      'transition-[transform,box-shadow,background-color] duration-200 active:translate-y-px',
      'focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#3157D5]',
      on ? `${onColor} shadow-[3px_3px_0px_#171717]` : 'bg-[#F5F1E8] text-[#4A4A4A] hover:bg-[#EBE5D8] shadow-[1px_1px_0px_#171717]'
    );

  return (
    <section className="bg-white border-4 border-[#171717] shadow-[8px_8px_0px_#171717] p-6 space-y-6 font-mono">
      {/* Header & Tabs */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 border-b-[3px] border-[#171717] pb-4">
        <div>
          <span className="text-[10px] bg-[#3157D5] text-white px-2 py-0.5 font-black uppercase border border-[#171717] shadow-[2px_2px_0px_#171717]">
            Visual evidence
          </span>
          <h2 className="text-xl md:text-2xl font-black uppercase text-[#171717] tracking-tight mt-2 font-sans">
            System flow
          </h2>
        </div>

        <div role="tablist" aria-label="Diagram" className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'ARCHITECTURE'}
            onClick={() => {
              setActiveTab('ARCHITECTURE');
              setSelectedNode(null);
            }}
            className={tabClass(activeTab === 'ARCHITECTURE', 'bg-[#3157D5] text-white')}
          >
            <Network className="w-4 h-4" aria-hidden />
            Architecture
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'INSTALLATION'}
            onClick={() => {
              setActiveTab('INSTALLATION');
              setSelectedNode(null);
            }}
            className={tabClass(activeTab === 'INSTALLATION', 'bg-[#F4C542] text-[#171717]')}
          >
            <Terminal className="w-4 h-4" aria-hidden />
            Install &amp; run
          </button>
        </div>
      </div>

      {/* Description */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
        <p className="text-sm text-[#171717] font-sans max-w-[70ch] [text-wrap:pretty]">{activeDiagram.description}</p>
        {activeDiagram.warnings && activeDiagram.warnings.length > 0 && (
          <div className="bg-[#FFF4F2] border-2 border-[#F27661] px-3 py-1.5 text-[10px] font-black text-[#C94430] flex items-center gap-1.5 shrink-0">
            <AlertTriangle className="w-3.5 h-3.5" aria-hidden />
            {activeDiagram.warnings.length} README discrepanc{activeDiagram.warnings.length === 1 ? 'y' : 'ies'}
          </div>
        )}
      </div>

      {activeTab === 'INSTALLATION' ? (
        /* Install & run: numbered steps joined by a rail */
        <ol className="space-y-0">
          {installDiagram.nodes.map((node, index) => {
            const isLast = index === installDiagram.nodes.length - 1;
            const isSelected = selectedNode?.id === node.id;
            const hasDiscrepancy = node.status === 'DISCREPANCY';
            const accent = accentFor(node.type, node.status);
            const runnable = node.command && node.command !== 'Not documented in README' && node.command !== 'Not required';
            return (
              <li key={node.id} className="grid grid-cols-[44px_1fr] gap-x-4">
                {/* Rail */}
                <div className="flex flex-col items-center" aria-hidden>
                  <span
                    style={{ background: accent.bg, color: accent.fg }}
                    className="w-10 h-10 shrink-0 border-2 border-[#171717] shadow-[2px_2px_0_#171717] flex items-center justify-center text-xs font-black tabular-nums"
                  >
                    {String(node.stepNumber ?? index + 1).padStart(2, '0')}
                  </span>
                  {!isLast && (
                    <span
                      className={clsx(
                        'flex-1 w-0 my-1 border-l-[3px]',
                        hasDiscrepancy ? 'border-dashed border-[#F27661]' : 'border-[#171717]'
                      )}
                    />
                  )}
                </div>

                {/* Step card */}
                <div
                  onClick={() => setSelectedNode(isSelected ? null : node)}
                  className={clsx(
                    'mb-5 text-left border-2 p-4 space-y-2.5 bg-white cursor-pointer',
                    'transition-[transform,box-shadow] duration-200 ease-out hover:-translate-y-0.5 hover:shadow-[5px_5px_0px_#171717]',
                    hasDiscrepancy ? 'border-[#F27661] bg-[#FFF9F7] shadow-[3px_3px_0px_#F27661]' : 'border-[#171717] shadow-[3px_3px_0px_#171717]',
                    isSelected && 'ring-[3px] ring-[#F4C542] ring-offset-2'
                  )}
                >
                  <span className="flex items-center justify-between gap-3">
                    <span className="flex items-center gap-2 font-sans font-bold text-[15px] text-[#171717]">
                      <NodeIcon type={node.type} />
                      {node.title}
                    </span>
                    <span
                      style={{ background: accent.bg, color: accent.fg }}
                      className="text-[9px] font-black px-2 py-0.5 border border-[#171717] shrink-0"
                    >
                      {hasDiscrepancy ? 'discrepancy' : humanize(node.type)}
                    </span>
                  </span>
                  {node.subtitle && <span className="block text-[11px] text-[#3157D5] font-bold truncate">{node.subtitle}</span>}

                  {node.command && (
                    <span className="flex items-center justify-between gap-2 bg-[#171717] px-3 py-2 text-[12px]">
                      <code className={clsx('truncate font-bold', runnable ? 'text-[#8ED8B0]' : 'text-[#9A9A9A] italic')}>
                        {runnable ? '$ ' : ''}
                        {node.command}
                      </code>
                      {runnable && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCopyCommand(node.command!);
                          }}
                          className="text-[#BDBDBD] hover:text-white shrink-0 p-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#F4C542]"
                          aria-label={copiedCmd === node.command ? 'Copied' : 'Copy command'}
                        >
                          {copiedCmd === node.command ? (
                            <Check className="w-3.5 h-3.5 text-[#8ED8B0]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                    </span>
                  )}

                  {node.discrepancyWarning && (
                    <span className="flex gap-2 bg-[#FFF4F2] border-l-4 border-[#F27661] px-3 py-2 text-[11px] text-[#171717] font-sans">
                      <AlertTriangle className="w-3.5 h-3.5 text-[#E4573F] shrink-0 mt-0.5" aria-hidden />
                      <span>{node.discrepancyWarning}</span>
                    </span>
                  )}

                  <span className="block text-[12px] text-[#4A4A4A] font-sans leading-relaxed max-w-[70ch]">
                    {node.description}
                  </span>
                </div>
              </li>
            );
          })}
        </ol>
      ) : (
        /* Architecture: layered diagram with drawn, labelled connections */
        <div className="space-y-3">
          <div className="relative border-2 border-[#171717]">
          {moreLeft && (
            <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 z-20 w-12 bg-gradient-to-r from-[#FAF8F5] to-transparent" />
          )}
          {moreRight && (
            <span aria-hidden className="pointer-events-none absolute inset-y-0 right-0 z-20 w-16 bg-gradient-to-l from-[#FAF8F5] to-transparent flex items-center justify-end pr-2">
              <span className="text-[10px] font-black text-[#171717] bg-[#F4C542] border border-[#171717] px-1.5 py-0.5 shadow-[1px_1px_0_#171717]">→</span>
            </span>
          )}
          <div ref={scrollerRef} className="evidence-board-surface overflow-x-auto">
            <div style={{ width: arch.layout.width, height: arch.layout.height }} className="relative">
              <svg width={arch.layout.width} height={arch.layout.height} className="absolute inset-0 overflow-visible" aria-hidden>
                <defs>
                  {[
                    ['flow-arrow-ink', INK],
                    ['flow-arrow-yarn', YARN],
                  ].map(([id, color]) => (
                    <marker
                      key={id}
                      id={id}
                      viewBox="0 0 10 10"
                      refX="9"
                      refY="5"
                      markerWidth="10"
                      markerHeight="10"
                      markerUnits="userSpaceOnUse"
                      orient="auto"
                    >
                      <path d="M 0 0.5 L 10 5 L 0 9.5 L 2.5 5 z" fill={color} />
                    </marker>
                  ))}
                </defs>
                {[false, true].map((pass) =>
                  arch.curves.map(({ edge, d, isBack }) => {
                    const lit = isLit(edge);
                    if (lit !== pass) return null;
                    return (
                      <path
                        key={(pass ? 'lit-' : '') + edge.id}
                        d={d}
                        fill="none"
                        stroke={lit ? YARN : INK}
                        strokeWidth={lit ? 3 : 2}
                        strokeLinecap="round"
                        strokeDasharray={!lit && isBack ? '2 5' : undefined}
                        markerEnd={`url(#${lit ? 'flow-arrow-yarn' : 'flow-arrow-ink'})`}
                        className={clsx('transition-opacity duration-200', lit && 'yarn-flow')}
                        style={{ opacity: lit ? 1 : focusId ? 0.15 : 0.7 }}
                      />
                    );
                  })
                )}
              </svg>

              {/* Edge labels */}
              {arch.curves.map(({ edge, mid }) =>
                edge.label ? (
                  <span
                    key={'lbl-' + edge.id}
                    style={{ left: mid.x, top: mid.y, opacity: !focusId || isLit(edge) ? 1 : 0.25 }}
                    className={clsx(
                      'absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap px-1.5 py-0.5 text-[9px] font-black border transition-opacity duration-200',
                      isLit(edge) ? 'bg-[#171717] text-white border-[#171717]' : 'bg-[#FAF8F5] text-[#4A4A4A] border-[#171717]/40'
                    )}
                  >
                    {edge.label.toLowerCase()}
                  </span>
                ) : null
              )}

              {/* Nodes */}
              {archDiagram.nodes.map((node) => {
                const pos = arch.layout.positions.get(node.id);
                if (!pos) return null;
                const accent = accentFor(node.type, node.status);
                const isSelected = selectedNode?.id === node.id;
                const dimmed = !!focusId && !neighbourIds.has(node.id);
                return (
                  <button
                    key={node.id}
                    type="button"
                    onClick={() => setSelectedNode(isSelected ? null : node)}
                    onMouseEnter={() => setHoveredId(node.id)}
                    onMouseLeave={() => setHoveredId(null)}
                    onFocus={() => setHoveredId(node.id)}
                    onBlur={() => setHoveredId(null)}
                    aria-pressed={isSelected}
                    style={{ left: pos.x, top: pos.y, width: NODE_W, height: NODE_H, opacity: dimmed ? 0.4 : 1 }}
                    className={clsx(
                      'absolute text-left bg-white border-2 border-[#171717] flex flex-col overflow-hidden',
                      'shadow-[3px_3px_0_#171717] transition-[transform,box-shadow,opacity] duration-200 ease-out',
                      'hover:-translate-y-0.5 hover:shadow-[5px_6px_0_#171717] active:translate-y-px',
                      'focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-[#3157D5]',
                      isSelected && 'ring-[3px] ring-[#F4C542] ring-offset-2 ring-offset-[#FAF8F5]'
                    )}
                  >
                    <span
                      style={{ background: accent.bg, color: accent.fg }}
                      className="flex items-center gap-1.5 px-3 py-1.5 border-b-2 border-[#171717] text-[10px] font-black uppercase tracking-wider"
                    >
                      <NodeIcon type={node.type} className="w-3.5 h-3.5" />
                      {humanize(node.type)}
                    </span>
                    <span className="flex-1 px-3 py-2 space-y-1 min-h-0">
                      <span className="block font-sans font-bold text-[14px] leading-tight text-[#171717] truncate">{node.title}</span>
                      {node.subtitle && <span className="block text-[10px] text-[#3157D5] font-bold truncate">{node.subtitle}</span>}
                      <span className="text-[11px] text-[#4A4A4A] font-sans leading-snug line-clamp-2 break-words">{node.description}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          </div>

          {/* Accessible / mobile-friendly list of the same connections */}
          {arch.edges.length > 0 && (
            <details className="group border-2 border-[#171717] bg-[#FAF8F5]">
              <summary className="cursor-pointer select-none px-3 py-2 text-[11px] font-black tracking-wider text-[#171717] hover:bg-[#F5F1E8]">
                Connections as a list ({arch.edges.length})
              </summary>
              <ul className="border-t-2 border-[#171717] divide-y divide-[#171717]/15">
                {arch.edges.map((edge) => (
                  <li key={edge.id} className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 px-3 py-2 text-[11px]">
                    <span className="font-bold text-[#171717] truncate">{titleOf(edge.source)}</span>
                    <span className="flex items-center gap-1 text-[#6B6B6B]">
                      <span className="w-5 border-t-2 border-[#171717]" aria-hidden />
                      {edge.label?.toLowerCase() || 'connects to'}
                      <span aria-hidden>→</span>
                    </span>
                    <span className="font-bold text-[#171717] truncate">{titleOf(edge.target)}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      {/* Evidence inspector */}
      {selectedNode && (
        <div className="border-2 border-[#171717] bg-[#F5F1E8] p-4 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-black text-[#3157D5] uppercase tracking-wider">Evidence · {selectedNode.title}</span>
            <button
              type="button"
              onClick={() => setSelectedNode(null)}
              className="p-1 text-[#4A4A4A] hover:text-[#171717]"
              aria-label="Close evidence"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-sm font-sans text-[#171717] max-w-[70ch]">{selectedNode.description}</p>
          <div className="bg-white p-3 border border-[#171717] text-xs font-mono break-words">{selectedNode.evidence}</div>
        </div>
      )}
    </section>
  );
};
