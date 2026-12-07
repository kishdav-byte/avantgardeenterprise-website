"use client"

import { useCallback, useEffect, useState } from 'react'
import { BookOpen, Check, FileText, ListOrdered, Loader2 } from 'lucide-react'
import type {
    AssignmentWithRelations,
    RcDraftSection,
    RcOutlineSection,
    RcSource,
} from '@/lib/rubric-coach-types'
import { ResearchPlaybook } from './ResearchPlaybook'
import { GuidedOutlineBuilder } from './GuidedOutlineBuilder'
import { SectionDraftingWorkspace } from './SectionDraftingWorkspace'

type WorkspaceTab = 'research' | 'outline' | 'drafting'

export function ResearchOutlineWorkspace({
    assignment,
    onAssignmentChange,
}: {
    assignment: AssignmentWithRelations
    onAssignmentChange: () => void
}) {
    const [activeTab, setActiveTab] = useState<WorkspaceTab>('research')
    const [sections, setSections] = useState<RcOutlineSection[]>([])
    const [sources, setSources] = useState<RcSource[]>([])
    const [drafts, setDrafts] = useState<RcDraftSection[]>([])
    const [focusedDraftId, setFocusedDraftId] = useState<string | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [togglingPhase, setTogglingPhase] = useState<'research' | 'outline' | 'drafting' | null>(null)

    const loadWorkspace = useCallback(async () => {
        setLoading(true)
        try {
            const res = await fetch(`/api/rubric-coach/assignments/${assignment.id}/outline`)
            const json = await res.json()
            if (!res.ok) throw new Error(json.error || 'Could not load research & outline workspace')
            setSections(json.sections ?? [])
            setSources(json.sources ?? [])
            setDrafts(json.drafts ?? [])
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

    const isResearchDone = Boolean(researchMilestone?.completed_at)
    const isOutlineLocked = Boolean(outlineMilestone?.completed_at)
    const isDraftingDone = Boolean(draftingMilestone?.completed_at)

    async function togglePhaseMilestone(phase: 'research' | 'outline' | 'drafting', currentDone: boolean) {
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

    async function handleCarryToDraft(outlineSectionIds: string[]) {
        const res = await fetch(`/api/rubric-coach/assignments/${assignment.id}/drafts`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ outline_section_ids: outlineSectionIds }),
        })
        const json = await res.json()
        if (!res.ok) throw new Error(json.error || 'Could not carry block to drafting')
        setDrafts(json.drafts ?? [])
        const firstCarried = Array.isArray(json.carried_ids) ? (json.carried_ids[0] as string | undefined) : undefined
        setFocusedDraftId(firstCarried ?? null)
        setActiveTab('drafting')
    }

    const claimsFilled = sections.filter((s) => (s.claim ?? '').trim().length > 0).length

    return (
        <div className="pt-4 border-t border-white/10 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <p className="text-[10px] font-black uppercase tracking-widest text-white/50">
                        Guided Research, 4-Paragraph Outline &amp; Drafting
                    </p>
                </div>

                {/* 3-Step Switcher */}
                <div className="flex flex-wrap gap-1.5">
                    <button
                        type="button"
                        onClick={() => setActiveTab('research')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[11px] font-bold uppercase tracking-wider transition-colors ${
                            activeTab === 'research'
                                ? 'bg-accent/15 border-accent/50 text-accent'
                                : 'bg-white/[0.02] border-white/10 text-white/60 hover:text-white'
                        }`}
                    >
                        {isResearchDone ? <Check size={12} className="text-emerald-300" /> : <BookOpen size={12} />}
                        1. Research ({sources.length})
                    </button>

                    <button
                        type="button"
                        onClick={() => setActiveTab('outline')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[11px] font-bold uppercase tracking-wider transition-colors ${
                            activeTab === 'outline'
                                ? 'bg-accent/15 border-accent/50 text-accent'
                                : 'bg-white/[0.02] border-white/10 text-white/60 hover:text-white'
                        }`}
                    >
                        {isOutlineLocked ? <Check size={12} className="text-emerald-300" /> : <ListOrdered size={12} />}
                        2. 4-Paragraph Outline ({claimsFilled}/4)
                    </button>

                    <button
                        type="button"
                        onClick={() => setActiveTab('drafting')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[11px] font-bold uppercase tracking-wider transition-colors ${
                            activeTab === 'drafting'
                                ? 'bg-accent/15 border-accent/50 text-accent'
                                : 'bg-white/[0.02] border-white/10 text-white/60 hover:text-white'
                        }`}
                    >
                        {isDraftingDone ? <Check size={12} className="text-emerald-300" /> : <FileText size={12} />}
                        3. Drafting ({drafts.length})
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
                    onCarryToDraft={handleCarryToDraft}
                    onGoToResearch={() => setActiveTab('research')}
                />
            ) : (
                <SectionDraftingWorkspace
                    assignmentId={assignment.id}
                    citationStyle={assignment.citation_style}
                    sections={sections}
                    sources={sources}
                    drafts={drafts}
                    focusedDraftId={focusedDraftId}
                    isDraftingDone={isDraftingDone}
                    togglingDraftingDone={togglingPhase === 'drafting'}
                    onDraftsChange={setDrafts}
                    onCarryToDraft={handleCarryToDraft}
                    onToggleDraftingDone={() => togglePhaseMilestone('drafting', isDraftingDone)}
                    onBackToOutline={() => setActiveTab('outline')}
                />
            )}
        </div>
    )
}
