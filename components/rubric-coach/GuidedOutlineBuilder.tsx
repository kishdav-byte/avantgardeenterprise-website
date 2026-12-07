"use client"

import { useCallback, useEffect, useRef, useState } from 'react'
import {
    AlertTriangle,
    ArrowRight,
    Check,
    ChevronDown,
    ChevronRight,
    Link2,
    Loader2,
    Lock,
    Sparkles,
    Unlock,
} from 'lucide-react'
import {
    OUTLINE_BLOCK_KEYS,
    OUTLINE_BLOCK_SPECS,
    OUTLINE_STAGES,
    getOutlineBlocksForStage,
    type OutlineBlockKey,
    type OutlineReview,
    type OutlineStageKey,
    type RcDraftSection,
    type RcOutlineSection,
    type RcSource,
} from '@/lib/rubric-coach-types'
import { inputClass } from './format'

type BlockDraftMap = Record<OutlineBlockKey, { claim: string; student_notes: string }>

function buildInitialDraftMap(sections: RcOutlineSection[]): BlockDraftMap {
    const entries = OUTLINE_BLOCK_KEYS.map((k) => [k, { claim: '', student_notes: '' }] as const)
    const map = Object.fromEntries(entries) as BlockDraftMap

    for (const sec of sections) {
        if (sec.label in map) {
            const k = sec.label as OutlineBlockKey
            map[k] = {
                claim: sec.claim ?? '',
                student_notes: sec.student_notes ?? '',
            }
        }
    }
    return map
}

const READINESS_BADGE: Record<OutlineReview['overall_readiness'], { label: string; cls: string }> = {
    needs_work: { label: 'Needs Structural Work', cls: 'bg-amber-500/15 text-amber-200 border-amber-500/30' },
    getting_close: { label: 'Getting Close', cls: 'bg-sky-500/15 text-sky-200 border-sky-500/30' },
    ready_to_draft: { label: 'Ready to Draft', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
}

export function GuidedOutlineBuilder({
    assignmentId,
    sections,
    sources,
    drafts,
    isResearchDone,
    isOutlineLocked,
    togglingOutlineLock,
    onSectionsSaved,
    onSourcesChange,
    onToggleOutlineLock,
    onOpenBlockInDrafting,
    onGoToResearch,
}: {
    assignmentId: string
    sections: RcOutlineSection[]
    sources: RcSource[]
    drafts: RcDraftSection[]
    isResearchDone: boolean
    isOutlineLocked: boolean
    togglingOutlineLock: boolean
    onSectionsSaved: (next: RcOutlineSection[]) => void
    onSourcesChange: (next: RcSource[]) => void
    onToggleOutlineLock: () => Promise<void>
    onOpenBlockInDrafting: (blockKey: OutlineBlockKey) => void
    onGoToResearch: () => void
}) {
    const [edits, setEdits] = useState<BlockDraftMap>(() => buildInitialDraftMap(sections))
    const [openStages, setOpenStages] = useState<Record<OutlineStageKey, boolean>>({
        opening: true,
        pros: true,
        cons: true,
        opinion_closing: true,
    })
    const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
    const [linkingKey, setLinkingKey] = useState<string | null>(null)
    const [checking, setChecking] = useState(false)
    const [review, setReview] = useState<OutlineReview | null>(null)
    const [reviewProvider, setReviewProvider] = useState<'ai' | 'heuristic' | null>(null)
    const [error, setError] = useState<string | null>(null)

    const editsRef = useRef<BlockDraftMap>(edits)
    editsRef.current = edits
    const sectionsRef = useRef(sections)
    sectionsRef.current = sections
    const dirtyKeysRef = useRef<Set<OutlineBlockKey>>(new Set())
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

    const flushSave = useCallback(async () => {
        if (timerRef.current) {
            clearTimeout(timerRef.current)
            timerRef.current = null
        }
        const keys = Array.from(dirtyKeysRef.current)
        if (keys.length === 0) return true

        dirtyKeysRef.current.clear()
        setSaveState('saving')
        const blocks = keys.map((key) => ({
            key,
            claim: editsRef.current[key].claim,
            student_notes: editsRef.current[key].student_notes,
        }))

        // Optimistically sync parent state so instant tab transitions show latest claims/notes
        onSectionsSaved(
            sectionsRef.current.map((sec) => {
                const k = sec.label as OutlineBlockKey
                if (!keys.includes(k)) return sec
                return {
                    ...sec,
                    claim: editsRef.current[k].claim,
                    student_notes: editsRef.current[k].student_notes,
                }
            })
        )

        try {
            const res = await fetch(`/api/rubric-coach/assignments/${assignmentId}/outline`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ blocks }),
            })
            const json = await res.json()
            if (!res.ok) throw new Error(json.error || 'Auto-save failed')
            if (Array.isArray(json.sections)) {
                onSectionsSaved(json.sections as RcOutlineSection[])
            }
            setSaveState('saved')
            return true
        } catch (err) {
            for (const k of keys) dirtyKeysRef.current.add(k)
            setSaveState('error')
            setError(err instanceof Error ? err.message : 'Could not save outline changes')
            return false
        }
    }, [assignmentId, onSectionsSaved])

    useEffect(() => {
        const dirtyKeys = dirtyKeysRef.current
        return () => {
            if (timerRef.current) clearTimeout(timerRef.current)
            if (dirtyKeys.size > 0) {
                void flushSave()
            }
        }
    }, [flushSave])

    function updateField(key: OutlineBlockKey, field: 'claim' | 'student_notes', value: string) {
        setEdits((prev) => ({
            ...prev,
            [key]: { ...prev[key], [field]: value },
        }))
        dirtyKeysRef.current.add(key)
        setSaveState('saving')
        if (timerRef.current) clearTimeout(timerRef.current)
        timerRef.current = setTimeout(() => {
            void flushSave()
        }, 700)
    }

    async function toggleSourceLink(sectionId: string, source: RcSource) {
        const current = source.cited_in_section_ids ?? []
        const isLinked = current.includes(sectionId)
        const nextIds = isLinked ? current.filter((id) => id !== sectionId) : [...current, sectionId]

        const previousSources = sources
        onSourcesChange(sources.map((s) => (s.id === source.id ? { ...s, cited_in_section_ids: nextIds } : s)))
        setLinkingKey(`${sectionId}:${source.id}`)

        try {
            const res = await fetch(`/api/rubric-coach/assignments/${assignmentId}/sources/${source.id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ cited_in_section_ids: nextIds }),
            })
            const json = await res.json()
            if (!res.ok) throw new Error(json.error || 'Could not update source link')
            onSourcesChange(sources.map((s) => (s.id === source.id ? (json.source as RcSource) : s)))
        } catch (err) {
            onSourcesChange(previousSources)
            setError(err instanceof Error ? err.message : 'Could not update source link')
        } finally {
            setLinkingKey(null)
        }
    }

    async function runStructureCheck() {
        setError(null)
        setChecking(true)
        await flushSave()
        try {
            const allBlocks = OUTLINE_BLOCK_SPECS.map((spec) => ({
                key: spec.key,
                claim: editsRef.current[spec.key].claim,
                student_notes: editsRef.current[spec.key].student_notes,
            }))
            const res = await fetch(`/api/rubric-coach/assignments/${assignmentId}/outline/check`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ blocks: allBlocks }),
            })
            const json = await res.json()
            if (!res.ok) throw new Error(json.error || 'Outline check failed')
            setReview(json.review as OutlineReview)
            setReviewProvider(json.provider ?? 'ai')
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Outline check failed')
        } finally {
            setChecking(false)
        }
    }

    async function handleOpenDrafting(blockKey: OutlineBlockKey) {
        await flushSave()
        onOpenBlockInDrafting(blockKey)
    }

    async function handleLockToggle() {
        await flushSave()
        await onToggleOutlineLock()
    }

    const sectionByKey = new Map(sections.map((s) => [s.label as OutlineBlockKey, s]))
    const draftWordsByOutlineId = new Map(
        drafts.filter((d) => d.outline_section_id).map((d) => [d.outline_section_id as string, d.word_count])
    )
    const reviewByKey = new Map((review?.blocks ?? []).map((b) => [b.block_key, b]))

    const totalBlocks = OUTLINE_BLOCK_SPECS.length
    const filledClaimsCount = OUTLINE_BLOCK_SPECS.filter(
        (spec) => edits[spec.key].claim.trim().length > 0
    ).length
    const canLockOutline = isResearchDone && filledClaimsCount === totalBlocks

    return (
        <div className="space-y-5">
            {/* Toolbar */}
            <div className="p-4 rounded-xl bg-white/[0.02] border border-white/10 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                        <p className="text-[10px] font-black uppercase tracking-widest text-accent">
                            Step 2 · 4-Stage Outline (~8–12 Pages Total)
                        </p>
                        <p className="text-xs text-white/50 mt-1 max-w-2xl">
                            Opening (~1–2 pages) · Research: Pros (4 blocks, ~3–4 pages) · Research: Cons (4 blocks, ~3–4
                            pages) · Opinion &amp; Closing (~1–2 pages). Prompts only—write your own claims and map logged
                            sources.
                        </p>
                    </div>
                    <div className="text-[11px] text-white/45 shrink-0">
                        {saveState === 'saving' && 'Saving to Supabase…'}
                        {saveState === 'saved' && 'Saved to Supabase'}
                        {saveState === 'error' && <span className="text-red-300">Save error</span>}
                    </div>
                </div>

                {!isResearchDone && (
                    <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/25 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-200">
                        <span className="inline-flex items-center gap-2">
                            <AlertTriangle size={14} className="shrink-0" />
                            Finish external research synthesis in Research Playbook before locking your outline.
                        </span>
                        <button
                            type="button"
                            onClick={onGoToResearch}
                            className="text-[11px] font-bold uppercase tracking-wider underline hover:text-white"
                        >
                            Open Research Playbook
                        </button>
                    </div>
                )}

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <button
                        type="button"
                        disabled={checking}
                        onClick={runStructureCheck}
                        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-accent/40 bg-accent/10 hover:bg-accent/20 text-accent text-xs font-bold uppercase tracking-wider disabled:opacity-40"
                    >
                        {checking ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                        Check 4-Stage Structure &amp; Sources
                    </button>

                    <button
                        type="button"
                        disabled={togglingOutlineLock || (!isOutlineLocked && !canLockOutline)}
                        onClick={handleLockToggle}
                        title={
                            !isResearchDone
                                ? 'Complete Research Synthesis in Tab 1 first'
                                : filledClaimsCount < totalBlocks
                                  ? `Write claims across all ${totalBlocks} blocks before locking`
                                  : undefined
                        }
                        className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-black uppercase tracking-widest transition-colors disabled:opacity-35 ${
                            isOutlineLocked
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25'
                                : 'bg-white text-black hover:bg-accent'
                        }`}
                    >
                        {togglingOutlineLock ? (
                            <Loader2 size={13} className="animate-spin" />
                        ) : isOutlineLocked ? (
                            <Unlock size={13} />
                        ) : (
                            <Lock size={13} />
                        )}
                        {isOutlineLocked
                            ? 'Outline Locked (Unlock)'
                            : `Lock Outline (${filledClaimsCount}/${totalBlocks})`}
                    </button>

                    <button
                        type="button"
                        onClick={() => void handleOpenDrafting('opening')}
                        className="ml-auto inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/15 hover:border-accent/50 text-xs font-bold uppercase tracking-wider text-white/85 hover:text-accent"
                    >
                        Open Section Drafting <ArrowRight size={13} />
                    </button>
                </div>

                {error && <p className="text-xs text-red-300">{error}</p>}
            </div>

            {/* AI Structural Review Summary */}
            {review && (
                <div className="p-4 rounded-xl bg-white/[0.03] border border-accent/25 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[10px] font-black uppercase tracking-widest text-accent">
                            4-Stage Outline Structural Review
                            {reviewProvider === 'heuristic' ? ' · Rule-Based Check' : ''}
                        </p>
                        <span
                            className={`px-2.5 py-0.5 rounded-full border text-[10px] font-bold uppercase tracking-wider ${
                                READINESS_BADGE[review.overall_readiness].cls
                            }`}
                        >
                            {READINESS_BADGE[review.overall_readiness].label}
                        </span>
                    </div>
                    <p className="text-xs text-white/85">{review.summary}</p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1 text-xs">
                        <div className="p-2.5 rounded-lg bg-black/25 border border-white/5">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-white/45">
                                Thesis &amp; Balance Alignment
                            </p>
                            <p className="text-white/75 mt-0.5">{review.thesis_alignment}</p>
                        </div>
                        <div className="p-2.5 rounded-lg bg-black/25 border border-white/5">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-white/45">Source Coverage</p>
                            <p className="text-white/75 mt-0.5">{review.source_coverage}</p>
                        </div>
                    </div>
                </div>
            )}

            {/* 4 Stages */}
            <div className="space-y-4">
                {OUTLINE_STAGES.map((stage) => {
                    const stageSpecs = getOutlineBlocksForStage(stage.key)
                    const stageFilled = stageSpecs.filter((sp) => edits[sp.key].claim.trim().length > 0).length
                    const isOpen = openStages[stage.key]

                    return (
                        <div key={stage.key} className="rounded-2xl border border-white/10 bg-white/[0.015] overflow-hidden">
                            <button
                                type="button"
                                onClick={() => setOpenStages((s) => ({ ...s, [stage.key]: !s[stage.key] }))}
                                className="w-full text-left p-4 flex flex-wrap items-center justify-between gap-3 hover:bg-white/[0.02]"
                            >
                                <div className="flex items-start gap-2.5 min-w-0">
                                    <span className="mt-0.5 text-accent">
                                        {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                                    </span>
                                    <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="text-[10px] font-black uppercase tracking-widest text-accent">
                                                Stage {stage.number}
                                            </span>
                                            <h3 className="text-sm font-bold text-white">{stage.title}</h3>
                                            <span className="px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-[10px] font-semibold text-white/70">
                                                {stage.pageTarget}
                                            </span>
                                        </div>
                                        <p className="text-xs text-white/45 mt-1">{stage.guidance}</p>
                                    </div>
                                </div>
                                <span
                                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider shrink-0 ${
                                        stageFilled === stageSpecs.length
                                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                            : 'bg-white/5 text-white/60 border border-white/10'
                                    }`}
                                >
                                    {stageFilled}/{stageSpecs.length} outlined
                                </span>
                            </button>

                            {isOpen && (
                                <div className="p-4 pt-0 space-y-3.5 border-t border-white/5">
                                    {stageSpecs.map((spec) => {
                                        const sec = sectionByKey.get(spec.key)
                                        const draftVal = edits[spec.key]
                                        const blockReview = reviewByKey.get(spec.key)
                                        const linkedSources = sec
                                            ? sources.filter((src) => (src.cited_in_section_ids ?? []).includes(sec.id))
                                            : []
                                        const draftedWords = sec ? draftWordsByOutlineId.get(sec.id) ?? 0 : 0

                                        return (
                                            <div
                                                key={spec.key}
                                                className="mt-3.5 p-4 rounded-xl bg-black/25 border border-white/10 space-y-3"
                                            >
                                                <div className="flex flex-wrap items-center justify-between gap-2">
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <span className="px-2 py-0.5 rounded bg-accent/15 text-accent text-[10px] font-black uppercase tracking-wider">
                                                            {spec.shortTag}
                                                        </span>
                                                        <h4 className="text-sm font-semibold text-white/95">{spec.title}</h4>
                                                        <span className="text-[11px] text-white/40">{spec.pageHint}</span>
                                                    </div>

                                                    <button
                                                        type="button"
                                                        onClick={() => void handleOpenDrafting(spec.key)}
                                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 hover:border-accent/40 text-[11px] font-bold uppercase tracking-wider text-white/80 hover:text-accent transition-colors"
                                                    >
                                                        {draftedWords > 0 ? (
                                                            <>
                                                                <Check size={12} className="text-emerald-300" />
                                                                Draft ({draftedWords}w)
                                                            </>
                                                        ) : (
                                                            <>
                                                                Write in Drafting <ArrowRight size={12} />
                                                            </>
                                                        )}
                                                    </button>
                                                </div>

                                                {/* Coaching Prompts */}
                                                <div className="p-3 rounded-lg bg-white/[0.02] border border-white/5 space-y-1">
                                                    <p className="text-[10px] font-bold uppercase tracking-widest text-white/40">
                                                        Coaching Prompts
                                                    </p>
                                                    <ul className="space-y-1 text-xs text-white/65 list-disc list-inside">
                                                        {spec.prompts.map((prompt, idx) => (
                                                            <li key={idx}>{prompt}</li>
                                                        ))}
                                                    </ul>
                                                </div>

                                                {/* Claim & Notes */}
                                                <div className="space-y-2.5">
                                                    <label className="block text-[10px] font-bold uppercase tracking-widest text-white/45">
                                                        {spec.claimLabel}
                                                        <input
                                                            type="text"
                                                            disabled={isOutlineLocked}
                                                            value={draftVal.claim}
                                                            onChange={(e) => updateField(spec.key, 'claim', e.target.value)}
                                                            onBlur={() => void flushSave()}
                                                            placeholder={spec.claimPlaceholder}
                                                            className={`${inputClass} mt-1 disabled:opacity-60`}
                                                        />
                                                    </label>

                                                    <label className="block text-[10px] font-bold uppercase tracking-widest text-white/45">
                                                        {spec.notesLabel}
                                                        <textarea
                                                            rows={2}
                                                            disabled={isOutlineLocked}
                                                            value={draftVal.student_notes}
                                                            onChange={(e) =>
                                                                updateField(spec.key, 'student_notes', e.target.value)
                                                            }
                                                            onBlur={() => void flushSave()}
                                                            placeholder={spec.notesPlaceholder}
                                                            className={`${inputClass} mt-1 disabled:opacity-60`}
                                                        />
                                                    </label>
                                                </div>

                                                {/* Source-Linking Selector */}
                                                <div className="space-y-1.5">
                                                    <p className="text-[10px] font-bold uppercase tracking-widest text-white/40 inline-flex flex-wrap items-center gap-1.5">
                                                        <Link2 size={11} className="text-accent" />
                                                        Linked Sources ({linkedSources.length})
                                                        {spec.expectsSources && linkedSources.length === 0 && (
                                                            <span className="text-amber-300/80 normal-case tracking-normal font-normal">
                                                                · Map at least 1 logged source
                                                            </span>
                                                        )}
                                                    </p>

                                                    {sources.length === 0 ? (
                                                        <p className="text-[11px] text-white/35">
                                                            No sources logged yet—{' '}
                                                            <button
                                                                type="button"
                                                                onClick={onGoToResearch}
                                                                className="text-accent hover:underline"
                                                            >
                                                                log sources in Research Playbook
                                                            </button>{' '}
                                                            to link them here.
                                                        </p>
                                                    ) : (
                                                        <div className="flex flex-wrap gap-1.5">
                                                            {sources.map((src) => {
                                                                const active = sec
                                                                    ? (src.cited_in_section_ids ?? []).includes(sec.id)
                                                                    : false
                                                                const busy = sec
                                                                    ? linkingKey === `${sec.id}:${src.id}`
                                                                    : false
                                                                return (
                                                                    <button
                                                                        key={src.id}
                                                                        type="button"
                                                                        disabled={!sec || busy || isOutlineLocked}
                                                                        onClick={() => sec && toggleSourceLink(sec.id, src)}
                                                                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] transition-colors disabled:opacity-50 ${
                                                                            active
                                                                                ? 'bg-accent/20 border-accent/50 text-accent font-semibold'
                                                                                : 'bg-white/[0.02] border-white/10 text-white/60 hover:border-white/25 hover:text-white'
                                                                        }`}
                                                                    >
                                                                        {busy ? (
                                                                            <Loader2 size={10} className="animate-spin" />
                                                                        ) : active ? (
                                                                            <Check size={10} />
                                                                        ) : null}
                                                                        <span className="truncate max-w-[210px]">
                                                                            {src.author ? `${src.author}: ` : ''}
                                                                            {src.title}
                                                                        </span>
                                                                    </button>
                                                                )
                                                            })}
                                                        </div>
                                                    )}
                                                </div>

                                                {/* Per-Block AI Structural Feedback */}
                                                {blockReview && (
                                                    <div
                                                        className={`p-3 rounded-lg border text-xs space-y-1 ${
                                                            blockReview.status === 'strong'
                                                                ? 'bg-emerald-500/5 border-emerald-500/25 text-emerald-100'
                                                                : blockReview.status === 'missing'
                                                                  ? 'bg-red-500/5 border-red-500/25 text-red-100'
                                                                  : 'bg-amber-500/5 border-amber-500/25 text-amber-100'
                                                        }`}
                                                    >
                                                        <p>
                                                            <span className="font-bold uppercase text-[10px] tracking-wider mr-2">
                                                                {blockReview.status === 'strong'
                                                                    ? 'Structure OK'
                                                                    : blockReview.status === 'missing'
                                                                      ? 'Missing'
                                                                      : 'Tighten'}
                                                                :
                                                            </span>
                                                            {blockReview.structural_feedback}
                                                        </p>
                                                        <p className="text-white/65">{blockReview.source_feedback}</p>
                                                        <p className="text-accent/90 italic">
                                                            Coach question: {blockReview.coaching_question}
                                                        </p>
                                                    </div>
                                                )}
                                            </div>
                                        )
                                    })}
                                </div>
                            )}
                        </div>
                    )
                })}
            </div>
        </div>
    )
}
