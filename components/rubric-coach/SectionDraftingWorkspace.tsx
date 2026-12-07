"use client"

import { useCallback, useEffect, useRef, useState } from 'react'
import {
    ArrowLeft,
    ArrowRight,
    BookmarkCheck,
    BookOpen,
    Check,
    CheckCircle2,
    Copy,
    Loader2,
} from 'lucide-react'
import {
    OUTLINE_BLOCK_SPECS,
    OUTLINE_STAGES,
    estimatePages,
    getOutlineBlocksForStage,
    type CitationStyle,
    type OutlineBlockKey,
    type RcDraftSection,
    type RcOutlineSection,
    type RcSource,
} from '@/lib/rubric-coach-types'
import { inputClass } from './format'

function countWords(text: string): number {
    const t = text.trim()
    return t ? t.split(/\s+/).length : 0
}

export function SectionDraftingWorkspace({
    assignmentId,
    citationStyle,
    sections,
    sources,
    drafts,
    selectedKey,
    onSelectKey,
    isDraftingDone,
    togglingDraftingDone,
    onDraftsChange,
    onToggleDraftingDone,
    onBackToOutline,
}: {
    assignmentId: string
    citationStyle: CitationStyle | null
    sections: RcOutlineSection[]
    sources: RcSource[]
    drafts: RcDraftSection[]
    selectedKey: OutlineBlockKey
    onSelectKey: (key: OutlineBlockKey) => void
    isDraftingDone: boolean
    togglingDraftingDone: boolean
    onDraftsChange: (next: RcDraftSection[]) => void
    onToggleDraftingDone: () => Promise<void>
    onBackToOutline: () => void
}) {
    const outlineByKey = new Map(sections.map((s) => [s.label as OutlineBlockKey, s]))
    const draftByOutlineId = new Map(
        drafts.filter((d) => d.outline_section_id).map((d) => [d.outline_section_id as string, d])
    )

    // Keyed by outline_section.id so every outline block is immediately editable even before its first DB save
    const [contents, setContents] = useState<Record<string, string>>(() => {
        const init: Record<string, string> = {}
        for (const sec of sections) {
            const existing = draftByOutlineId.get(sec.id)
            init[sec.id] = existing?.content ?? ''
        }
        return init
    })
    const [saveStatus, setSaveStatus] = useState<Record<string, 'saving' | 'saved' | 'snapshot' | 'error'>>({})
    const [copiedAll, setCopiedAll] = useState(false)

    const contentsRef = useRef(contents)
    contentsRef.current = contents
    const draftsRef = useRef(drafts)
    draftsRef.current = drafts
    const timersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({})

    useEffect(() => {
        setContents((prev) => {
            const next = { ...prev }
            let changed = false
            for (const sec of sections) {
                if (!(sec.id in next)) {
                    const existing = draftsRef.current.find((d) => d.outline_section_id === sec.id)
                    next[sec.id] = existing?.content ?? ''
                    changed = true
                }
            }
            return changed ? next : prev
        })
    }, [sections, drafts])

    const persistBlock = useCallback(
        async (outlineSectionId: string, content: string, snapshot = false) => {
            if (timersRef.current[outlineSectionId]) {
                clearTimeout(timersRef.current[outlineSectionId])
                delete timersRef.current[outlineSectionId]
            }
            setSaveStatus((s) => ({ ...s, [outlineSectionId]: 'saving' }))
            const existing = draftsRef.current.find((d) => d.outline_section_id === outlineSectionId)

            try {
                const res = await fetch(`/api/rubric-coach/assignments/${assignmentId}/drafts`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        id: existing?.id,
                        outline_section_id: outlineSectionId,
                        content,
                        snapshot,
                    }),
                })
                const json = await res.json()
                if (!res.ok) throw new Error(json.error || 'Save failed')
                const saved = json.draft as RcDraftSection
                const existsInList = draftsRef.current.some((d) => d.id === saved.id)
                const nextList = existsInList
                    ? draftsRef.current.map((d) => (d.id === saved.id ? saved : d))
                    : [...draftsRef.current, saved].sort((a, b) => a.position - b.position)
                onDraftsChange(nextList)
                setSaveStatus((s) => ({ ...s, [outlineSectionId]: snapshot ? 'snapshot' : 'saved' }))
            } catch {
                setSaveStatus((s) => ({ ...s, [outlineSectionId]: 'error' }))
            }
        },
        [assignmentId, onDraftsChange]
    )

    useEffect(() => {
        const timers = timersRef.current
        return () => {
            for (const [outlineSecId, t] of Object.entries(timers)) {
                clearTimeout(t)
                void persistBlock(outlineSecId, contentsRef.current[outlineSecId] ?? '', false)
            }
        }
    }, [persistBlock])

    function handleContentChange(outlineSectionId: string, value: string) {
        setContents((prev) => ({ ...prev, [outlineSectionId]: value }))
        setSaveStatus((s) => ({ ...s, [outlineSectionId]: 'saving' }))
        if (timersRef.current[outlineSectionId]) clearTimeout(timersRef.current[outlineSectionId])
        timersRef.current[outlineSectionId] = setTimeout(() => {
            void persistBlock(outlineSectionId, value, false)
        }, 700)
    }

    function insertOwnClaim(outlineSectionId: string, claim: string) {
        if (!claim.trim()) return
        const current = contents[outlineSectionId] ?? ''
        const next = current.trim() ? `${claim.trim()} ${current}` : claim.trim()
        handleContentChange(outlineSectionId, next)
    }

    async function copyCombinedDraft() {
        const ordered = OUTLINE_BLOCK_SPECS.map((spec) => {
            const sec = outlineByKey.get(spec.key)
            if (!sec) return ''
            return (contents[sec.id] ?? '').trim()
        })
            .filter(Boolean)
            .join('\n\n')
        if (!ordered) return
        await navigator.clipboard.writeText(ordered)
        setCopiedAll(true)
        setTimeout(() => setCopiedAll(false), 2000)
    }

    function selectBlockWithFlush(nextKey: OutlineBlockKey) {
        const currentSec = outlineByKey.get(selectedKey)
        if (currentSec && timersRef.current[currentSec.id]) {
            void persistBlock(currentSec.id, contentsRef.current[currentSec.id] ?? '', false)
        }
        onSelectKey(nextKey)
    }

    const totalWords = OUTLINE_BLOCK_SPECS.reduce((sum, spec) => {
        const sec = outlineByKey.get(spec.key)
        return sum + (sec ? countWords(contents[sec.id] ?? '') : 0)
    }, 0)
    const totalPages = estimatePages(totalWords)

    const activeSpecIndex = Math.max(
        0,
        OUTLINE_BLOCK_SPECS.findIndex((s) => s.key === selectedKey)
    )
    const activeSpec = OUTLINE_BLOCK_SPECS[activeSpecIndex]
    const activeStage = OUTLINE_STAGES.find((st) => st.key === activeSpec.stage)!
    const activeOutline = outlineByKey.get(activeSpec.key)
    const activeDraft = activeOutline ? draftByOutlineId.get(activeOutline.id) : undefined
    const activeValue = activeOutline ? contents[activeOutline.id] ?? '' : ''
    const activeWords = countWords(activeValue)
    const activePages = estimatePages(activeWords)
    const activeSave = activeOutline ? saveStatus[activeOutline.id] : undefined

    const stageWords = getOutlineBlocksForStage(activeStage.key).reduce((sum, sp) => {
        const sec = outlineByKey.get(sp.key)
        return sum + (sec ? countWords(contents[sec.id] ?? '') : 0)
    }, 0)
    const stagePages = estimatePages(stageWords)

    const mappedSources = activeOutline
        ? sources.filter((src) => {
              const ids = src.cited_in_section_ids ?? []
              return ids.includes(activeOutline.id) || (activeDraft ? ids.includes(activeDraft.id) : false)
          })
        : []

    const prevSpec = activeSpecIndex > 0 ? OUTLINE_BLOCK_SPECS[activeSpecIndex - 1] : null
    const nextSpec =
        activeSpecIndex < OUTLINE_BLOCK_SPECS.length - 1 ? OUTLINE_BLOCK_SPECS[activeSpecIndex + 1] : null

    return (
        <div className="space-y-4">
            {/* Top Summary Bar */}
            <div className="p-4 rounded-xl bg-white/[0.02] border border-white/10 flex flex-wrap items-center justify-between gap-3">
                <div>
                    <p className="text-[10px] font-black uppercase tracking-widest text-accent">
                        Step 3 · Section Drafting (Active Writing Space)
                    </p>
                    <p className="text-xs text-white/50 mt-1">
                        Total paper length:{' '}
                        <span className="text-white font-semibold">
                            {totalWords} words · ~{totalPages} pages
                        </span>{' '}
                        <span className="text-white/35">(250 words ≈ 1 double-spaced page · target ~8–12 pages)</span>
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {totalWords > 0 && (
                        <button
                            type="button"
                            onClick={copyCombinedDraft}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 hover:border-accent/40 text-xs font-bold uppercase tracking-wider text-white/80 hover:text-accent"
                        >
                            {copiedAll ? <Check size={12} /> : <Copy size={12} />}
                            {copiedAll ? 'Copied Full Draft' : 'Copy Full Draft'}
                        </button>
                    )}

                    <button
                        type="button"
                        disabled={togglingDraftingDone}
                        onClick={onToggleDraftingDone}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-black uppercase tracking-widest transition-colors disabled:opacity-40 ${
                            isDraftingDone
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                : 'bg-white text-black hover:bg-accent'
                        }`}
                    >
                        {togglingDraftingDone ? (
                            <Loader2 size={12} className="animate-spin" />
                        ) : (
                            <CheckCircle2 size={12} />
                        )}
                        {isDraftingDone ? 'Drafting Complete' : 'Mark Drafting Complete'}
                    </button>
                </div>
            </div>

            {/* 2-Column Active Writing Layout: Section Selector + Focused Editor Pane */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
                {/* Left Section Selector */}
                <aside className="xl:col-span-4 p-3.5 rounded-xl bg-white/[0.02] border border-white/10 space-y-3">
                    {OUTLINE_STAGES.map((stage) => {
                        const specs = getOutlineBlocksForStage(stage.key)
                        const sWords = specs.reduce((sum, sp) => {
                            const sec = outlineByKey.get(sp.key)
                            return sum + (sec ? countWords(contents[sec.id] ?? '') : 0)
                        }, 0)
                        return (
                            <div key={stage.key} className="space-y-1">
                                <div className="flex items-center justify-between px-1">
                                    <p className="text-[10px] font-black uppercase tracking-widest text-white/45">
                                        {stage.number}. {stage.title.split('—')[0].trim()}
                                    </p>
                                    <span className="text-[10px] text-white/35">
                                        ~{estimatePages(sWords)} pp / {stage.pageTarget.replace(' total', '')}
                                    </span>
                                </div>
                                <div className="space-y-1">
                                    {specs.map((sp) => {
                                        const sec = outlineByKey.get(sp.key)
                                        const w = sec ? countWords(contents[sec.id] ?? '') : 0
                                        const isSelected = sp.key === activeSpec.key
                                        return (
                                            <button
                                                key={sp.key}
                                                type="button"
                                                onClick={() => selectBlockWithFlush(sp.key)}
                                                className={`w-full text-left px-2.5 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 transition-colors ${
                                                    isSelected
                                                        ? 'bg-accent/15 border-accent/50 text-white font-semibold'
                                                        : 'bg-white/[0.015] border-white/5 text-white/65 hover:border-white/20 hover:text-white'
                                                }`}
                                            >
                                                <span className="truncate">
                                                    <span className="text-accent font-bold mr-1.5">{sp.shortTag}</span>
                                                    {sp.title.split('—')[1]?.trim() ?? sp.title}
                                                </span>
                                                <span
                                                    className={`text-[10px] shrink-0 ${
                                                        w >= sp.targetWordsMin ? 'text-emerald-300' : 'text-white/35'
                                                    }`}
                                                >
                                                    {w}w
                                                </span>
                                            </button>
                                        )
                                    })}
                                </div>
                            </div>
                        )
                    })}
                </aside>

                {/* Right Active Writing Pane */}
                <div className="xl:col-span-8 p-4 rounded-xl bg-white/[0.02] border border-white/10 space-y-4 min-w-0">
                    {/* Selected Block Header + Live Word/Page Estimate + Save Status */}
                    <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-white/5">
                        <div>
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="px-2 py-0.5 rounded bg-accent/15 text-accent text-[10px] font-black uppercase tracking-wider">
                                    {activeSpec.shortTag}
                                </span>
                                <h3 className="text-sm font-bold text-white">{activeSpec.title}</h3>
                            </div>
                            <p className="text-[11px] text-white/45 mt-1">
                                Block target: {activeSpec.pageHint} · Stage {activeStage.number} total: ~{stagePages} pp of{' '}
                                {activeStage.pageTarget}
                            </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2.5 text-[11px]">
                            <span className="px-2.5 py-1 rounded-lg bg-white/5 border border-white/10 text-white/85 font-semibold">
                                {activeWords} words · ~{activePages} pp
                            </span>
                            <span className="text-white/45">
                                {activeSave === 'saving' && 'Saving to Supabase…'}
                                {activeSave === 'saved' && 'Saved to Supabase'}
                                {activeSave === 'snapshot' && (
                                    <span className="text-emerald-300">Snapshot saved</span>
                                )}
                                {activeSave === 'error' && <span className="text-red-300">Save error</span>}
                                {!activeSave && 'Ready'}
                            </span>
                            {activeOutline && (
                                <button
                                    type="button"
                                    disabled={!activeValue.trim()}
                                    onClick={() => void persistBlock(activeOutline.id, activeValue, true)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-white/10 hover:border-accent/40 text-[10px] font-bold uppercase tracking-wider text-white/75 hover:text-accent disabled:opacity-30"
                                >
                                    <BookmarkCheck size={11} /> Snapshot
                                </button>
                            )}
                        </div>
                    </div>

                    {/* Selected Block Coaching Prompt + Outline Claim + Linked Sources */}
                    <div className="p-3.5 rounded-xl bg-black/25 border border-white/5 space-y-3 text-xs">
                        <div>
                            <p className="text-[10px] font-bold uppercase tracking-widest text-accent mb-1">
                                Coaching Prompts for {activeSpec.shortTag}
                            </p>
                            <ul className="space-y-1 text-white/70 list-disc list-inside">
                                {activeSpec.prompts.map((p, idx) => (
                                    <li key={idx}>{p}</li>
                                ))}
                            </ul>
                        </div>

                        {activeOutline && (
                            <div className="pt-2 border-t border-white/5 flex flex-wrap items-start justify-between gap-2">
                                <div className="space-y-1 min-w-0 flex-1">
                                    <p className="text-[10px] font-bold uppercase tracking-widest text-white/40">
                                        Your Outline Claim &amp; Notes
                                    </p>
                                    <p className="text-white/90 font-medium">
                                        {activeOutline.claim?.trim() || (
                                            <span className="text-white/35 italic">
                                                No claim written in 4-Stage Outline yet.
                                            </span>
                                        )}
                                    </p>
                                    {activeOutline.student_notes?.trim() && (
                                        <p className="text-white/60 whitespace-pre-line">{activeOutline.student_notes}</p>
                                    )}
                                </div>
                                {activeOutline.claim?.trim() && (
                                    <button
                                        type="button"
                                        onClick={() => insertOwnClaim(activeOutline.id, activeOutline.claim ?? '')}
                                        className="px-2.5 py-1 rounded border border-white/10 hover:border-accent/40 text-[10px] font-bold uppercase tracking-wider text-accent shrink-0"
                                    >
                                        Insert my claim
                                    </button>
                                )}
                            </div>
                        )}

                        <div className="pt-2 border-t border-white/5">
                            <div className="flex items-center justify-between gap-2 mb-1">
                                <p className="text-[10px] font-bold uppercase tracking-widest text-white/40 inline-flex items-center gap-1.5">
                                    <BookOpen size={11} className="text-accent" />
                                    Linked Sources ({mappedSources.length})
                                    {citationStyle ? ` · Cite in ${citationStyle}` : ''}
                                </p>
                                <button
                                    type="button"
                                    onClick={onBackToOutline}
                                    className="text-[10px] font-bold uppercase tracking-wider text-accent hover:underline"
                                >
                                    Edit links in Outline
                                </button>
                            </div>
                            {mappedSources.length === 0 ? (
                                <p className="text-[11px] text-white/35">
                                    No logged sources linked to {activeSpec.shortTag} yet.
                                </p>
                            ) : (
                                <ul className="space-y-1">
                                    {mappedSources.map((src) => (
                                        <li key={src.id} className="text-[11px] text-white/75">
                                            <span className="font-semibold text-accent">
                                                {src.author ? `${src.author} — ` : ''}
                                                {src.title}
                                            </span>
                                            {src.published_on ? ` (${src.published_on})` : ''}
                                            {src.notes ? ` · ${src.notes}` : ''}
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    </div>

                    {/* Clean Active Writing Textarea */}
                    {activeOutline && (
                        <textarea
                            rows={11}
                            value={activeValue}
                            onChange={(e) => handleContentChange(activeOutline.id, e.target.value)}
                            onBlur={() => void persistBlock(activeOutline.id, activeValue, false)}
                            placeholder={`Write your ${activeSpec.shortTag} draft here in your own words (${activeSpec.pageHint})…`}
                            className={`${inputClass} min-h-[260px] leading-relaxed`}
                        />
                    )}

                    {/* Previous / Next Block Navigation */}
                    <div className="flex items-center justify-between pt-1">
                        {prevSpec ? (
                            <button
                                type="button"
                                onClick={() => selectBlockWithFlush(prevSpec.key)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 hover:border-white/25 text-xs text-white/70 hover:text-white"
                            >
                                <ArrowLeft size={12} /> {prevSpec.shortTag}
                            </button>
                        ) : (
                            <span />
                        )}

                        {nextSpec && (
                            <button
                                type="button"
                                onClick={() => selectBlockWithFlush(nextSpec.key)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 hover:border-accent/40 text-xs font-semibold text-white/85 hover:text-accent"
                            >
                                Next: {nextSpec.shortTag} <ArrowRight size={12} />
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    )
}
