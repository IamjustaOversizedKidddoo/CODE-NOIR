'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { CaseHeader } from '@/components/detective/CaseHeader';
import { DetectiveSidebar } from '@/components/detective/DetectiveSidebar';
import { CaseBreadcrumb } from '@/components/detective/CaseBreadcrumb';
import { CrimeSceneBoard, BoardNode, BoardEdge } from '@/components/detective/CrimeSceneBoard';
import { GlobalSearchModal } from '@/components/detective/GlobalSearchModal';

/**
 * The raw graph mixes files and every symbol (thousands of nodes). The board shows
 * files only: symbol-to-symbol CALLS are rolled up into weighted file-to-file
 * connections, and each file card carries its symbol count.
 */
function buildFileBoard(graph: any): { nodes: BoardNode[]; edges: BoardEdge[] } {
  if (!graph?.nodes) return { nodes: [], edges: [] };

  const fileIdByPath = new Map<string, string>();
  const fileOf = new Map<string, string>(); // any node id -> owning file id
  const symbolCount = new Map<string, number>();
  for (const n of graph.nodes) {
    if (n.type === 'FILE') {
      fileIdByPath.set(n.path, n.id);
      fileOf.set(n.id, n.id);
    }
  }
  for (const n of graph.nodes) {
    if (n.type !== 'SYMBOL') continue;
    const fileId = fileIdByPath.get(n.path);
    if (!fileId) continue;
    fileOf.set(n.id, fileId);
    symbolCount.set(fileId, (symbolCount.get(fileId) || 0) + 1);
  }

  const merged = new Map<string, BoardEdge>();
  for (const e of graph.edges || []) {
    const source = fileOf.get(e.source);
    const target = fileOf.get(e.target);
    if (!source || !target || source === target) continue;
    const key = `${source}->${target}`;
    const existing = merged.get(key);
    if (existing) {
      existing.weight = (existing.weight || 1) + 1;
      if (e.relationship === 'IMPORTS') existing.relationship = 'IMPORTS';
    } else {
      merged.set(key, { id: key, source, target, relationship: e.relationship || 'CALLS', weight: 1 });
    }
  }

  const nodes: BoardNode[] = graph.nodes
    .filter((n: any) => n.type === 'FILE')
    .map((n: any) => ({
      id: n.id,
      name: n.name,
      path: n.path,
      type: n.isEntry ? 'ENTRY_POINT' : 'CORE_MODULE',
      subsystem: n.path?.split('/')[1]?.toUpperCase() || 'ROOT',
      symbolCount: symbolCount.get(n.id) || 0,
      confidence: 'CONFIRMED',
    }));

  return { nodes, edges: [...merged.values()] };
}

export default function CrimeSceneBoardPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const caseId = params?.caseId as string;

  const [project, setProject] = useState<any>(null);
  const [graphData, setGraphData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const board = useMemo(() => buildFileBoard(graphData), [graphData]);

  useEffect(() => {
    if (!caseId) return;

    async function loadData() {
      try {
        const [projRes, graphRes] = await Promise.all([
          fetch(`/api/cases/${caseId}`),
          fetch(`/api/cases/${caseId}/graph`),
        ]);
        const pData = await projRes.json();
        const gData = await graphRes.json();

        if (pData.success) setProject(pData.case || pData.project);
        if (gData.success) setGraphData(gData.graph);
      } catch (err) {
        console.error('Failed to load board data:', err);
      } finally {
        setLoading(false);
      }
    }

    loadData();
  }, [caseId]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F5F1E8] text-[#171717] font-mono flex flex-col items-center justify-center p-8 space-y-4">
        <div className="w-12 h-12 border-4 border-[#3157D5] border-t-transparent animate-spin" />
        <span className="text-sm font-black tracking-widest text-[#171717]">
          // ASSEMBLING CRIME SCENE PINBOARD & EVIDENCE YARN...
        </span>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F5F1E8] text-[#171717] font-mono flex flex-col">
      <CaseHeader
        caseId={caseId}
        caseNumber={project?.caseNumber || caseId}
        projectName={project?.name || 'Crime Scene'}
        primaryLang={project?.primaryLang || 'TypeScript'}
        totalFiles={project?.totalFiles || project?.files?.length || 0}
        totalSymbols={project?.totalSymbols || project?.symbols?.length || 0}
        status={project?.status || 'READY'}
        onOpenSearch={() => setSearchOpen(true)}
      />

      <CaseBreadcrumb
        caseId={caseId}
        subsystemName="ARCHITECTURE GRAPH"
        fileOrSymbolName={searchParams?.get('highlight') || searchParams?.get('file') || undefined}
      />

      <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
        <DetectiveSidebar caseId={caseId} />

        <main className="flex-1 p-6 md:p-8 overflow-y-auto space-y-6 bg-[#F5F1E8]">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-[10px] text-[#3157D5] font-black uppercase tracking-widest block">
                VISUAL ARCHITECTURE BOARD // EVIDENCE MAP
              </span>
              <h2 className="text-xl font-black text-[#171717] uppercase">CRIME SCENE RECONSTRUCTION</h2>
            </div>
            <div className="stamp-classified text-xs bg-[#F27661] text-white border-[#F27661]">
              PINBOARD PINNED
            </div>
          </div>

          <CrimeSceneBoard
            caseId={caseId}
            nodes={board.nodes}
            edges={board.edges}
          />
        </main>
      </div>

      <GlobalSearchModal
        isOpen={searchOpen}
        onClose={() => setSearchOpen(false)}
        caseId={caseId}
        files={project?.files || []}
        symbols={project?.symbols || []}
      />
    </div>
  );
}
