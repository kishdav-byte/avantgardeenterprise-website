"use client"

import { useCallback, useEffect, useState } from 'react'
import { BookOpen, Check, FileText, ListOrdered, Loader2, ShieldCheck } from 'lucide-react'
import {
    OUTLINE_BLOCK_SPECS,
    estimatePages,
    type AssignmentWithRelations,
    type OutlineBlockKey,
    type RcDraftAudit,
    type RcDraftSection,
    type RcOutlineSection,
    type RcSource,
} from '@/lib/rubric-coach-types'
import { ResearchPlaybook } from './ResearchPlaybook'
import { GuidedOutlineBuilder } from './GuidedOutlineBuilder'
import { SectionDraftingWorkspace } from './SectionDraftingWorkspace'
import { RubricAuditPanel } from './RubricAuditPanel'

type WorkspaceTab = 'research' | 'outline' | 'drafting' | 'audit'
type SupportedPhase = 'research' | 'outline' | 'drafting' | 'self_audit'

export function ResearchOutlineWorkspace({
    assignment,
    onAssignmentChange,
}: {
    assignment: AssignmentWithRelations
    onAssignmentChange: () => void
}) {
    const [activeTab, setActiveTab] = useState<WorkspaceTab>('research')
    const [selectedBlockKey, setSelectedBlockKey] = useState<OutlineBlockKey>('opening')
    const [sections, setSections] = useState<RcOutlineSection[]>([])
    const [sources, setSources] = useState<RcSource[]>([])
    const [drafts, setDrafts] = useState<RcDraftSection[]>([])
    const [latestAudit, setLatestAudit] = useState<RcDraftAudit | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [togglingPhase, setTogglingPhase] = useState<SupportedPhase | null>(null)

    const loadWorkspace = useCallback(async () => {
        setLoading(true)
        try {
            const res = await fetch(`/api/rubric-coach/assignments/${assignment.id}/outline`)
            const json = await res.json()
            if (!res.ok) throw new Error(json.error || 'Could not load writing workspace')
            setSections(json.sections ?? [])
            setSources(json.sources ?? [])
            setDrafts(json.drafts ?? [])
            setLatestAudit(json.latest_audit ?? null)
            setError(null)
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not load workspace')
        } finally {
            setLoading(false)
        }
    }, [assignment.id])

    useEffect(() => {
        void loadWorkspace()
    }, [loadWorkspace])

    const milestones = assignment.rc_milestones ?? []
    const researchMilestone = milestones.find((m) => m.phase === 'research')
    const outlineMilestone = milestones.find((m) => m.phase === 'outline')
    const draftingMilestone = milestones.find((m) => m.phase === 'drafting')
    const selfAuditMilestone = milestones.find((m) => m.phase === 'self_audit')

    const isResearchDone = Boolean(researchMilestone?.completed_at)
    const isOutlineLocked = Boolean(outlineMilestone?.completed_at)
    const isDraftingDone = Boolean(draftingMilestone?.completed_at)
    const isSelfAuditDone = Boolean(selfAuditMilestone?.completed_at)

    async function togglePhaseMilestone(phase: SupportedPhase, currentDone: boolean) {
        setTogglingPhase(phase)
        try {
            const res = await fetch(`/api/rubric-coach/assignments/${assignment.id}/milestones`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ phase, completed: !currentDone }),
            })
            if (res.ok) {
                onAssignmentChange()
            }
        } finally {
            setTogglingPhase(null)
        }
    }

    function handleOpenBlockInDrafting(blockKey: OutlineBlockKey) {
        setSelectedBlockKey(blockKey)
        setActiveTab('drafting')
    }

    const totalBlocks = OUTLINE_BLOCK_SPECS.length
    const claimsFilled = sections.filter((s) => (s.claim ?? '').trim().length > 0).length
    const totalDraftWords = drafts.reduce((sum, d) => sum + (d.word_count || 0), 0)

    return (
        <div className="pt-4 border-t border-white/10 space-y-4 min-w-0">
            <div className="space-y-3">
                <p className="text-[10px] font-black uppercase tracking-widest text-white/50">
                    Guided Writing &amp; Outline Workspace
                </p>

                {/* 4-Tab Bar */}
                <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Guided Writing & Outline Workspace">
                    <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === 'research'}
                        onClick={() => setActiveTab('research')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[11px] font-bold uppercase tracking-wider transition-colors ${
                            activeTab === 'research'
                                ? 'bg-accent/15 border-accent/50 text-accent'
                                : 'bg-white/[0.02] border-white/10 text-white/60 hover:text-white'
                        }`}
                    >
                        {isResearchDone ? <Check size={12} className="text-emerald-300" /> : <BookOpen size={12} />}
                        Research Playbook ({sources.length})
                    </button>

                    <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === 'outline'}
                        onClick={() => setActiveTab('outline')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[11px] font-bold uppercase tracking-wider transition-colors ${
                            activeTab === 'outline'
                                ? 'bg-accent/15 border-accent/50 text-accent'
                                : 'bg-white/[0.02] border-white/10 text-white/60 hover:text-white'
                        }`}
                    >
                        {isOutlineLocked ? <Check size={12} className="text-emerald-300" /> : <ListOrdered size={12} />}
                        4-Stage Outline ({claimsFilled}/{totalBlocks})
                    </button>

                    <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === 'drafting'}
                        onClick={() => setActiveTab('drafting')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[11px] font-bold uppercase tracking-wider transition-colors ${
                            activeTab === 'drafting'
                                ? 'bg-accent/15 border-accent/50 text-accent'
                                : 'bg-white/[0.02] border-white/10 text-white/60 hover:text-white'
                        }`}
                    >
                        {isDraftingDone ? <Check size={12} className="text-emerald-300" /> : <FileText size={12} />}
                        Section Drafting (~{estimatePages(totalDraftWords)} pp)
                    </button>

                    <button
                        type="button"
                        role="tab"
                        aria-selected={activeTab === 'audit'}
                        onClick={() => setActiveTab('audit')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[11px] font-bold uppercase tracking-wider transition-colors ${
                            activeTab === 'audit'
                                ? 'bg-accent/15 border-accent/50 text-accent'
                                : 'bg-white/[0.02] border-white/10 text-white/60 hover:text-white'
                        }`}
                    >
                        {isSelfAuditDone ? <Check size={12} className="text-emerald-300" /> : <ShieldCheck size={12} />}
                        Rubric Audit
                    </button>
                </div>
            </div>

            {loading ? (
                <div className="flex items-center justify-center py-10 text-accent">
                    <Loader2 size={20} className="animate-spin" />
                </div>
            ) : error ? (
                <div className="p-3 rounded-xl border border-red-500/30 bg-red-500/10 text-xs text-red-300">{error}</div>
            ) : activeTab === 'research' ? (
                <ResearchPlaybook
                    assignment={assignment}
                    sources={sources}
                    sections={sections}
                    isResearchDone={isResearchDone}
                    researchDueAt={researchMilestone?.due_at ?? null}
                    togglingMilestone={togglingPhase === 'research'}
                    onToggleResearchDone={() => togglePhaseMilestone('research', isResearchDone)}
                    onSourcesChange={setSources}
                    onContinueToOutline={() => setActiveTab('outline')}
                />
            ) : activeTab === 'outline' ? (
                <GuidedOutlineBuilder
                    assignmentId={assignment.id}
                    sections={sections}
                    sources={sources}
                    drafts={drafts}
                    isResearchDone={isResearchDone}
                    isOutlineLocked={isOutlineLocked}
                    togglingOutlineLock={togglingPhase === 'outline'}
                    onSectionsSaved={setSections}
                    onSourcesChange={setSources}
                    onToggleOutlineLock={() => togglePhaseMilestone('outline', isOutlineLocked)}
                    onOpenBlockInDrafting={handleOpenBlockInDrafting}
                    onGoToResearch={() => setActiveTab('research')}
                />
            ) : activeTab === 'drafting' ? (
                <SectionDraftingWorkspace
                    assignmentId={assignment.id}
                    citationStyle={assignment.citation_style}
                    sections={sections}
                    sources={sources}
                    drafts={drafts}
                    selectedKey={selectedBlockKey}
                    onSelectKey={setSelectedBlockKey}
                    isDraftingDone={isDraftingDone}
                    togglingDraftingDone={togglingPhase === 'drafting'}
                    onDraftsChange={setDrafts}
                    onToggleDraftingDone={() => togglePhaseMilestone('drafting', isDraftingDone)}
                    onBackToOutline={() => setActiveTab('outline')}
                />
            ) : (
                <RubricAuditPanel
                    assignment={assignment}
                    sections={sections}
                    sources={sources}
                    drafts={drafts}
                    latestAudit={latestAudit}
                    isSelfAuditDone={isSelfAuditDone}
                    togglingSelfAudit={togglingPhase === 'self_audit'}
                    onAuditSaved={setLatestAudit}
                    onToggleSelfAuditDone={() => togglePhaseMilestone('self_audit', isSelfAuditDone)}
                />
            )}
        </div>
    )
}
