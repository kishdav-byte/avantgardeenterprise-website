"use client"

import { useCallback, useEffect, useRef, useState } from 'react'
import {
    AlertTriangle,
    ArrowRight,
    Check,
    Link2,
    Loader2,
    Lock,
    Sparkles,
    Unlock,
} from 'lucide-react'
import {
    OUTLINE_BLOCK_SPECS,
    type OutlineBlockKey,
    type OutlineReview,
    type RcDraftSection,
    type RcOutlineSection,
    type RcSource,
} from '@/lib/rubric-coach-types'
import { inputClass } from './format'

type BlockDraftMap = Record<OutlineBlockKey, { claim: string; student_notes: string }>

function buildInitialDraftMap(sections: RcOutlineSection[]): BlockDraftMap {
    const map = {
        paragraph_1_thesis: { claim: '', student_notes: '' },
        paragraph_2_core_argument: { claim: '', student_notes: '' },
        paragraph_3_counterpoint_or_pillar: { claim: '', student_notes: '' },
        paragraph_4_conclusion: { claim: '', student_notes: '' },
    } satisfies BlockDraftMap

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
    onCarryToDraft,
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
    onCarryToDraft: (outlineSectionIds: string[]) => Promise<void>
    onGoToResearch: () => void
}) {
    const [edits, setEdits] = useState<BlockDraftMap>(() => buildInitialDraftMap(sections))
    const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
    const [linkingKey, setLinkingKey] = useState<string | null>(null)
    const [checking, setChecking] = useState(false)
    const [carryingId, setCarryingId] = useState<string | null>(null)
    const [review, setReview] = useState<OutlineReview | null>(null)
    const [reviewProvider, setReviewProvider] = useState<'ai' | 'heuristic' | null>(null)
    const [error, setError] = useState<string | null>(null)

    const editsRef = useRef<BlockDraftMap>(edits)
    editsRef.current = edits
    const dirtyKeysRef = useRef<Set<OutlineBlockKey>>(new Set())
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

    const sectionsRef = useRef(sections)
    sectionsRef.current = sections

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

        // Optimistically sync parent state so quick tab switches never show stale claims/notes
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

        // Optimistic update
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

    async function handleCarry(ids: string[], tag: string) {
        if (ids.length === 0) return
        setError(null)
        setCarryingId(tag)
        await flushSave()
        try {
            await onCarryToDraft(ids)
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not carry block to drafting')
        } finally {
            setCarryingId(null)
        }
    }

    async function handleLockToggle() {
        await flushSave()
        await onToggleOutlineLock()
    }

    const sectionByKey = new Map(sections.map((s) => [s.label as OutlineBlockKey, s]))
    const draftedOutlineIds = new Set(drafts.map((d) => d.outline_section_id).filter(Boolean))
    const reviewByKey = new Map((review?.blocks ?? []).map((b) => [b.block_key, b]))

    const filledClaimsCount = OUTLINE_BLOCK_SPECS.filter(
        (spec) => edits[spec.key].claim.trim().length > 0
    ).length
    const canLockOutline = isResearchDone && filledClaimsCount === 4

    return (
        <div className="space-y-5">
            {/* Toolbar & Academic Integrity Banner */}
            <div className="p-4 rounded-xl bg-white/[0.02] border border-white/10 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                        <p className="text-[10px] font-black uppercase tracking-widest text-accent">
                            Step 2 · Guided 4-Paragraph Outline Builder
                        </p>
                        <p className="text-xs text-white/50 mt-1 max-w-2xl">
                            Prompts only—write your own thesis and topic claims below, link supporting sources, and run a
                            structural check before carrying blocks into drafting.
                        </p>
                    </div>
                    <div className="text-[11px] text-white/40 shrink-0">
                        {saveState === 'saving' && 'Saving…'}
                        {saveState === 'saved' && 'All changes saved'}
                        {saveState === 'error' && <span className="text-red-300">Save error</span>}
                    </div>
                </div>

                {!isResearchDone && (
                    <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/25 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-200">
                        <span className="inline-flex items-center gap-2">
                            <AlertTriangle size={14} className="shrink-0" />
                            Finish external research synthesis in Step 1 before locking your outline.
                        </span>
                        <button
                            type="button"
                            onClick={onGoToResearch}
                            className="text-[11px] font-bold uppercase tracking-wider underline hover:text-white"
                        >
                            Go to Step 1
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
                        AI Check Structure &amp; Sources
                    </button>

                    <button
                        type="button"
                        disabled={togglingOutlineLock || (!isOutlineLocked && !canLockOutline)}
                        onClick={handleLockToggle}
                        title={
                            !isResearchDone
                                ? 'Complete Research Synthesis in Step 1 first'
                                : filledClaimsCount < 4
                                  ? 'Write a claim in all 4 outline blocks before locking'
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
                        {isOutlineLocked ? 'Outline Locked (Unlock)' : `Lock Outline (${filledClaimsCount}/4)`}
                    </button>

                    <button
                        type="button"
                        disabled={carryingId !== null || sections.length === 0}
                        onClick={() => handleCarry(sections.map((s) => s.id), 'all')}
                        className="ml-auto inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/15 hover:border-accent/50 text-xs font-bold uppercase tracking-wider text-white/85 hover:text-accent disabled:opacity-40"
                    >
                        {carryingId === 'all' ? <Loader2 size={13} className="animate-spin" /> : <ArrowRight size={13} />}
                        Carry All 4 to Drafting
                    </button>
                </div>

                {error && <p className="text-xs text-red-300">{error}</p>}
            </div>

            {/* AI Structural Review Summary */}
            {review && (
                <div className="p-4 rounded-xl bg-white/[0.03] border border-accent/25 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[10px] font-black uppercase tracking-widest text-accent">
                            Outline Structural &amp; Source-Mapping Review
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
                            <p className="text-[10px] font-bold uppercase tracking-wider text-white/45">Thesis Alignment</p>
                            <p className="text-white/75 mt-0.5">{review.thesis_alignment}</p>
                        </div>
                        <div className="p-2.5 rounded-lg bg-black/25 border border-white/5">
                            <p className="text-[10px] font-bold uppercase tracking-wider text-white/45">Source Coverage</p>
                            <p className="text-white/75 mt-0.5">{review.source_coverage}</p>
                        </div>
                    </div>
                </div>
            )}

            {/* 4 Structured Outline Blocks */}
            <div className="space-y-4">
                {OUTLINE_BLOCK_SPECS.map((spec) => {
                    const sec = sectionByKey.get(spec.key)
                    const draftVal = edits[spec.key]
                    const blockReview = reviewByKey.get(spec.key)
                    const linkedSources = sec
                        ? sources.filter((src) => (src.cited_in_section_ids ?? []).includes(sec.id))
                        : []
                    const alreadyCarried = sec ? draftedOutlineIds.has(sec.id) : false

                    return (
                        <div
                            key={spec.key}
                            className="p-4 rounded-xl bg-white/[0.02] border border-white/10 space-y-3.5"
                        >
                            <div className="flex flex-wrap items-start justify-between gap-3">
                                <div>
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="px-2 py-0.5 rounded bg-accent/15 text-accent text-[10px] font-black uppercase tracking-wider">
                                            {spec.shortTag}
                                        </span>
                                        <h4 className="text-sm font-bold text-white/95">{spec.title}</h4>
                                        <code className="text-[10px] text-white/30 font-mono">{spec.key}</code>
                                    </div>
                                </div>

                                {sec && (
                                    <button
                                        type="button"
                                        disabled={carryingId !== null}
                                        onClick={() => handleCarry([sec.id], sec.id)}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 hover:border-accent/40 text-[11px] font-bold uppercase tracking-wider text-white/80 hover:text-accent transition-colors disabled:opacity-40"
                                    >
                                        {carryingId === sec.id ? (
                                            <Loader2 size={12} className="animate-spin" />
                                        ) : alreadyCarried ? (
                                            <Check size={12} className="text-emerald-300" />
                                        ) : (
                                            <ArrowRight size={12} />
                                        )}
                                        {alreadyCarried ? 'Open in Drafting' : 'Carry to Drafting'}
                                    </button>
                                )}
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

                            {/* Claim & Notes Inputs */}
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
                                        onChange={(e) => updateField(spec.key, 'student_notes', e.target.value)}
                                        onBlur={() => void flushSave()}
                                        placeholder={spec.notesPlaceholder}
                                        className={`${inputClass} mt-1 disabled:opacity-60`}
                                    />
                                </label>
                            </div>

                            {/* Source-Linking Selector */}
                            <div className="space-y-1.5">
                                <div className="flex items-center justify-between">
                                    <p className="text-[10px] font-bold uppercase tracking-widest text-white/40 inline-flex items-center gap-1.5">
                                        <Link2 size={11} className="text-accent" />
                                        Supporting Sources Mapped ({linkedSources.length})
                                        {spec.expectsSources && linkedSources.length === 0 && (
                                            <span className="text-amber-300/80 normal-case tracking-normal font-normal">
                                                · Link at least 1 logged source
                                            </span>
                                        )}
                                    </p>
                                </div>

                                {sources.length === 0 ? (
                                    <p className="text-[11px] text-white/35">
                                        No sources logged yet—{' '}
                                        <button
                                            type="button"
                                            onClick={onGoToResearch}
                                            className="text-accent hover:underline"
                                        >
                                            log sources in Step 1
                                        </button>{' '}
                                        to link them here.
                                    </p>
                                ) : (
                                    <div className="flex flex-wrap gap-1.5">
                                        {sources.map((src) => {
                                            const active = sec
                                                ? (src.cited_in_section_ids ?? []).includes(sec.id)
                                                : false
                                            const busy = sec ? linkingKey === `${sec.id}:${src.id}` : false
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
                                    <p className="text-accent/90 italic">Coach question: {blockReview.coaching_question}</p>
                                </div>
                            )}
                        </div>
                    )
                })}
            </div>
        </div>
    )
}
