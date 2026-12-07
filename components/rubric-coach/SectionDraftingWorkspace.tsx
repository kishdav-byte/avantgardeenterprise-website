"use client"

import { useCallback, useEffect, useRef, useState } from 'react'
import {
    ArrowLeft,
    BookmarkCheck,
    Check,
    CheckCircle2,
    Copy,
    Loader2,
    Plus,
} from 'lucide-react'
import {
    getOutlineBlockSpec,
    type CitationStyle,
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
    focusedDraftId,
    isDraftingDone,
    togglingDraftingDone,
    onDraftsChange,
    onCarryToDraft,
    onToggleDraftingDone,
    onBackToOutline,
}: {
    assignmentId: string
    citationStyle: CitationStyle | null
    sections: RcOutlineSection[]
    sources: RcSource[]
    drafts: RcDraftSection[]
    focusedDraftId: string | null
    isDraftingDone: boolean
    togglingDraftingDone: boolean
    onDraftsChange: (next: RcDraftSection[]) => void
    onCarryToDraft: (outlineSectionIds: string[]) => Promise<void>
    onToggleDraftingDone: () => Promise<void>
    onBackToOutline: () => void
}) {
    const [contents, setContents] = useState<Record<string, string>>(() =>
        Object.fromEntries(drafts.map((d) => [d.id, d.content ?? '']))
    )
    const [saveStatus, setSaveStatus] = useState<Record<string, 'saving' | 'saved' | 'snapshot' | 'error'>>({})
    const [copiedAll, setCopiedAll] = useState(false)

    const contentsRef = useRef(contents)
    contentsRef.current = contents
    const draftsRef = useRef(drafts)
    draftsRef.current = drafts
    const timersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({})
    const cardRefs = useRef<Record<string, HTMLDivElement | null>>({})

    // Sync any newly carried draft sections into local map without clobbering active typing
    useEffect(() => {
        setContents((prev) => {
            const next = { ...prev }
            let changed = false
            for (const d of drafts) {
                if (!(d.id in next)) {
                    next[d.id] = d.content ?? ''
                    changed = true
                }
            }
            return changed ? next : prev
        })
    }, [drafts])

    // Scroll to the newly carried section when entering from the Outline Builder
    useEffect(() => {
        if (!focusedDraftId) return
        const el = cardRefs.current[focusedDraftId]
        if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
        }
    }, [focusedDraftId])

    const persistDraft = useCallback(
        async (draftId: string, content: string, snapshot = false) => {
            if (timersRef.current[draftId]) {
                clearTimeout(timersRef.current[draftId])
                delete timersRef.current[draftId]
            }
            setSaveStatus((s) => ({ ...s, [draftId]: 'saving' }))
            try {
                const res = await fetch(`/api/rubric-coach/assignments/${assignmentId}/drafts`, {
                    method: 'PATCH',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ id: draftId, content, snapshot }),
                })
                const json = await res.json()
                if (!res.ok) throw new Error(json.error || 'Save failed')
                const updated = json.draft as RcDraftSection
                onDraftsChange(draftsRef.current.map((d) => (d.id === draftId ? updated : d)))
                setSaveStatus((s) => ({ ...s, [draftId]: snapshot ? 'snapshot' : 'saved' }))
            } catch {
                setSaveStatus((s) => ({ ...s, [draftId]: 'error' }))
            }
        },
        [assignmentId, onDraftsChange]
    )

    useEffect(() => {
        const timers = timersRef.current
        return () => {
            for (const [draftId, t] of Object.entries(timers)) {
                clearTimeout(t)
                void persistDraft(draftId, contentsRef.current[draftId] ?? '', false)
            }
        }
    }, [persistDraft])

    function handleContentChange(draftId: string, value: string) {
        setContents((prev) => ({ ...prev, [draftId]: value }))
        setSaveStatus((s) => ({ ...s, [draftId]: 'saving' }))
        if (timersRef.current[draftId]) clearTimeout(timersRef.current[draftId])
        timersRef.current[draftId] = setTimeout(() => {
            void persistDraft(draftId, value, false)
        }, 700)
    }

    function insertOwnClaim(draftId: string, claim: string) {
        if (!claim.trim()) return
        const current = contents[draftId] ?? ''
        const next = current.trim() ? `${claim.trim()} ${current}` : claim.trim()
        handleContentChange(draftId, next)
    }

    async function copyCombinedDraft() {
        const ordered = [...drafts]
            .sort((a, b) => a.position - b.position)
            .map((d) => (contents[d.id] ?? d.content ?? '').trim())
            .filter(Boolean)
            .join('\n\n')
        if (!ordered) return
        await navigator.clipboard.writeText(ordered)
        setCopiedAll(true)
        setTimeout(() => setCopiedAll(false), 2000)
    }

    const outlineById = new Map(sections.map((s) => [s.id, s]))
    const carriedOutlineIds = new Set(drafts.map((d) => d.outline_section_id).filter(Boolean))
    const uncarriedSections = sections.filter((s) => !carriedOutlineIds.has(s.id))
    const totalWords = drafts.reduce((sum, d) => sum + countWords(contents[d.id] ?? d.content ?? ''), 0)

    return (
        <div className="space-y-5">
            {/* Header Bar */}
            <div className="p-4 rounded-xl bg-white/[0.02] border border-white/10 flex flex-wrap items-center justify-between gap-3">
                <div>
                    <p className="text-[10px] font-black uppercase tracking-widest text-accent">
                        Step 3 · Section Drafting Workspace
                    </p>
                    <p className="text-xs text-white/50 mt-1">
                        Each carried outline block pins your own claim, notes, and mapped sources above your paragraph editor.
                        {' '}Total drafted: <span className="text-white/85 font-semibold">{totalWords} words</span>.
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <button
                        type="button"
                        onClick={onBackToOutline}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 hover:border-white/25 text-xs text-white/70 hover:text-white"
                    >
                        <ArrowLeft size={12} /> Outline
                    </button>

                    {drafts.length > 0 && (
                        <button
                            type="button"
                            onClick={copyCombinedDraft}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 hover:border-accent/40 text-xs font-bold uppercase tracking-wider text-white/80 hover:text-accent"
                        >
                            {copiedAll ? <Check size={12} /> : <Copy size={12} />}
                            {copiedAll ? 'Copied Draft' : 'Copy Full Draft'}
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

            {/* Quick-carry pills for any outline blocks not yet carried */}
            {uncarriedSections.length > 0 && (
                <div className="p-3 rounded-xl bg-white/[0.02] border border-dashed border-white/10 flex flex-wrap items-center gap-2">
                    <span className="text-[11px] text-white/45 mr-1">Carry outline block into drafting:</span>
                    {uncarriedSections.map((sec) => {
                        const spec = getOutlineBlockSpec(sec.label)
                        return (
                            <button
                                key={sec.id}
                                type="button"
                                onClick={() => void onCarryToDraft([sec.id])}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/5 hover:bg-accent/20 border border-white/10 hover:border-accent/40 text-xs text-white/80 hover:text-accent"
                            >
                                <Plus size={11} /> {spec?.shortTag ?? ''} {spec?.title.split('·')[1]?.trim() ?? sec.label}
                            </button>
                        )
                    })}
                </div>
            )}

            {drafts.length === 0 ? (
                <div className="p-8 rounded-xl border border-dashed border-white/10 text-center space-y-3">
                    <p className="text-sm text-white/60">
                        No outline blocks have been carried into drafting yet.
                    </p>
                    <button
                        type="button"
                        onClick={() => sections.length > 0 && void onCarryToDraft(sections.map((s) => s.id))}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white text-black hover:bg-accent text-xs font-black uppercase tracking-widest"
                    >
                        <Plus size={13} /> Carry All 4 Outline Blocks
                    </button>
                </div>
            ) : (
                <div className="space-y-4">
                    {[...drafts]
                        .sort((a, b) => a.position - b.position)
                        .map((draft) => {
                            const linkedOutline = draft.outline_section_id
                                ? outlineById.get(draft.outline_section_id)
                                : undefined
                            const spec = linkedOutline ? getOutlineBlockSpec(linkedOutline.label) : undefined
                            const mappedSources = sources.filter((src) => {
                                const ids = src.cited_in_section_ids ?? []
                                return (
                                    ids.includes(draft.id) ||
                                    (draft.outline_section_id ? ids.includes(draft.outline_section_id) : false)
                                )
                            })
                            const value = contents[draft.id] ?? ''
                            const words = countWords(value)
                            const status = saveStatus[draft.id]
                            const isFocused = focusedDraftId === draft.id

                            return (
                                <div
                                    key={draft.id}
                                    ref={(el) => {
                                        cardRefs.current[draft.id] = el
                                    }}
                                    className={`p-4 rounded-xl bg-white/[0.02] border space-y-3 transition-colors ${
                                        isFocused ? 'border-accent/50' : 'border-white/10'
                                    }`}
                                >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div className="flex items-center gap-2">
                                            {spec && (
                                                <span className="px-2 py-0.5 rounded bg-accent/15 text-accent text-[10px] font-black uppercase tracking-wider">
                                                    {spec.shortTag}
                                                </span>
                                            )}
                                            <h4 className="text-sm font-bold text-white/95">{draft.label}</h4>
                                        </div>

                                        <div className="flex items-center gap-3 text-[11px] text-white/45">
                                            <span>{words} words</span>
                                            {status === 'saving' && <span>Saving…</span>}
                                            {status === 'saved' && <span>Saved</span>}
                                            {status === 'snapshot' && (
                                                <span className="text-emerald-300">Snapshot saved</span>
                                            )}
                                            {status === 'error' && <span className="text-red-300">Save error</span>}
                                            <button
                                                type="button"
                                                disabled={!value.trim()}
                                                onClick={() => void persistDraft(draft.id, value, true)}
                                                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-white/10 hover:border-accent/40 text-[10px] font-bold uppercase tracking-wider text-white/70 hover:text-accent disabled:opacity-30"
                                            >
                                                <BookmarkCheck size={11} /> Snapshot
                                            </button>
                                        </div>
                                    </div>

                                    {/* Carried Outline Blueprint (Student's own claim, notes & linked sources) */}
                                    {linkedOutline && (
                                        <div className="p-3 rounded-lg bg-black/25 border border-white/5 space-y-2 text-xs">
                                            <div className="flex flex-wrap items-start justify-between gap-2">
                                                <div className="space-y-1">
                                                    <p className="text-[10px] font-bold uppercase tracking-widest text-white/40">
                                                        Carried Outline Claim
                                                    </p>
                                                    <p className="text-white/90 font-medium">
                                                        {linkedOutline.claim?.trim() || (
                                                            <span className="text-white/35 italic">
                                                                No claim written in outline yet
                                                            </span>
                                                        )}
                                                    </p>
                                                </div>
                                                {linkedOutline.claim?.trim() && (
                                                    <button
                                                        type="button"
                                                        onClick={() => insertOwnClaim(draft.id, linkedOutline.claim ?? '')}
                                                        className="px-2.5 py-1 rounded border border-white/10 hover:border-accent/40 text-[10px] font-bold uppercase tracking-wider text-accent shrink-0"
                                                    >
                                                        Insert my claim
                                                    </button>
                                                )}
                                            </div>

                                            {linkedOutline.student_notes?.trim() && (
                                                <div>
                                                    <p className="text-[10px] font-bold uppercase tracking-widest text-white/40">
                                                        Your Plan Notes
                                                    </p>
                                                    <p className="text-white/65 mt-0.5 whitespace-pre-line">
                                                        {linkedOutline.student_notes}
                                                    </p>
                                                </div>
                                            )}

                                            {mappedSources.length > 0 && (
                                                <div className="pt-1 border-t border-white/5">
                                                    <p className="text-[10px] font-bold uppercase tracking-widest text-white/40 mb-1">
                                                        Mapped Sources
                                                        {citationStyle ? ` (Cite in ${citationStyle})` : ''}
                                                    </p>
                                                    <ul className="space-y-1">
                                                        {mappedSources.map((src) => (
                                                            <li key={src.id} className="text-[11px] text-white/70">
                                                                <span className="font-semibold text-accent">
                                                                    {src.author ? `${src.author} — ` : ''}
                                                                    {src.title}
                                                                </span>
                                                                {src.published_on ? ` (${src.published_on})` : ''}
                                                                {src.notes ? ` · ${src.notes}` : ''}
                                                            </li>
                                                        ))}
                                                    </ul>
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    <textarea
                                        rows={5}
                                        value={value}
                                        onChange={(e) => handleContentChange(draft.id, e.target.value)}
                                        onBlur={() => void persistDraft(draft.id, value, false)}
                                        placeholder="Draft this paragraph in your own words using your carried claim and mapped sources above…"
                                        className={inputClass}
                                    />
                                </div>
                            )
                        })}
                </div>
            )}
        </div>
    )
}
