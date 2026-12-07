"use client"

import { useEffect, useState } from 'react'
import {
    ArrowRight,
    BookOpen,
    Check,
    CheckCircle2,
    Circle,
    ExternalLink,
    Loader2,
    Pencil,
    Plus,
    Trash2,
    X,
} from 'lucide-react'
import {
    getOutlineBlockSpec,
    type AssignmentWithRelations,
    type RcOutlineSection,
    type RcSource,
} from '@/lib/rubric-coach-types'
import { fmtDateTime, inputClass } from './format'

interface PlaybookChecklistState {
    gathered: boolean
    synthesizedExternal: boolean
}

interface SourceFormState {
    title: string
    author: string
    container: string
    published_on: string
    url: string
    doi: string
    notes: string
}

const EMPTY_SOURCE: SourceFormState = {
    title: '',
    author: '',
    container: '',
    published_on: '',
    url: '',
    doi: '',
    notes: '',
}

export function ResearchPlaybook({
    assignment,
    sources,
    sections,
    isResearchDone,
    researchDueAt,
    togglingMilestone,
    onToggleResearchDone,
    onSourcesChange,
    onContinueToOutline,
}: {
    assignment: AssignmentWithRelations
    sources: RcSource[]
    sections: RcOutlineSection[]
    isResearchDone: boolean
    researchDueAt: string | null
    togglingMilestone: boolean
    onToggleResearchDone: () => Promise<void>
    onSourcesChange: (next: RcSource[]) => void
    onContinueToOutline: () => void
}) {
    const storageKey = `rc_playbook_${assignment.id}`
    const [checks, setChecks] = useState<PlaybookChecklistState>({
        gathered: false,
        synthesizedExternal: false,
    })
    const [formOpen, setFormOpen] = useState(false)
    const [editingId, setEditingId] = useState<string | null>(null)
    const [form, setForm] = useState<SourceFormState>(EMPTY_SOURCE)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)

    useEffect(() => {
        try {
            const raw = window.localStorage.getItem(storageKey)
            if (raw) {
                const parsed = JSON.parse(raw) as Partial<PlaybookChecklistState>
                setChecks({
                    gathered: Boolean(parsed.gathered),
                    synthesizedExternal: Boolean(parsed.synthesizedExternal),
                })
            }
        } catch {
            // Ignore localStorage unavailability
        }
    }, [storageKey])

    function toggleLocalCheck(field: keyof PlaybookChecklistState) {
        setChecks((prev) => {
            const next = { ...prev, [field]: !prev[field] }
            try {
                window.localStorage.setItem(storageKey, JSON.stringify(next))
            } catch {
                // Ignore localStorage unavailability
            }
            return next
        })
    }

    function openAddForm() {
        setEditingId(null)
        setForm(EMPTY_SOURCE)
        setError(null)
        setFormOpen(true)
    }

    function openEditForm(src: RcSource) {
        setEditingId(src.id)
        setForm({
            title: src.title,
            author: src.author ?? '',
            container: src.container ?? '',
            published_on: src.published_on ?? '',
            url: src.url ?? '',
            doi: src.doi ?? '',
            notes: src.notes ?? '',
        })
        setError(null)
        setFormOpen(true)
    }

    async function saveSource(e: React.FormEvent) {
        e.preventDefault()
        if (!form.title.trim()) {
            setError('Source title is required.')
            return
        }
        setSaving(true)
        setError(null)
        try {
            const url = editingId
                ? `/api/rubric-coach/assignments/${assignment.id}/sources/${editingId}`
                : `/api/rubric-coach/assignments/${assignment.id}/sources`
            const res = await fetch(url, {
                method: editingId ? 'PATCH' : 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(form),
            })
            const json = await res.json()
            if (!res.ok) throw new Error(json.error || 'Could not save source')

            const saved = json.source as RcSource
            if (editingId) {
                onSourcesChange(sources.map((s) => (s.id === editingId ? saved : s)))
            } else {
                onSourcesChange([...sources, saved])
            }
            setForm(EMPTY_SOURCE)
            setEditingId(null)
            setFormOpen(false)
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Could not save source')
        } finally {
            setSaving(false)
        }
    }

    async function deleteSource(sourceId: string) {
        const res = await fetch(`/api/rubric-coach/assignments/${assignment.id}/sources/${sourceId}`, {
            method: 'DELETE',
        })
        if (res.ok) {
            onSourcesChange(sources.filter((s) => s.id !== sourceId))
        }
    }

    const sectionTagById = new Map<string, string>()
    for (const sec of sections) {
        const spec = getOutlineBlockSpec(sec.label)
        sectionTagById.set(sec.id, spec?.shortTag ?? sec.label)
    }

    const hasLoggedSources = sources.length > 0

    return (
        <div className="space-y-5">
            {/* External Research Notebook Playbook Checklist */}
            <div className="p-4 rounded-xl bg-white/[0.02] border border-white/10 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                        <p className="text-[10px] font-black uppercase tracking-widest text-accent">
                            Step 1 · External Research Notebook Playbook
                        </p>
                        <p className="text-xs text-white/50 mt-1 max-w-2xl">
                            Synthesize your readings in your own words first. Rubric Coach guides your workflow and tracks
                            your source log—it never ingests or summarizes articles for you.
                        </p>
                    </div>
                    <a
                        href="https://notebooklm.google.com"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 hover:border-accent/40 text-[11px] font-bold uppercase tracking-wider text-white/80 hover:text-accent transition-colors"
                    >
                        Open NotebookLM <ExternalLink size={12} />
                    </a>
                </div>

                <ol className="space-y-2 text-xs">
                    <li>
                        <button
                            type="button"
                            onClick={() => toggleLocalCheck('gathered')}
                            className="w-full text-left flex items-start gap-3 p-2.5 rounded-lg bg-white/[0.02] hover:bg-white/[0.04] border border-white/5"
                        >
                            <span className="text-accent mt-0.5 shrink-0">
                                {checks.gathered || isResearchDone ? <Check size={14} /> : <Circle size={14} />}
                            </span>
                            <div>
                                <p className="font-semibold text-white/90">
                                    1. Gather credible sources aligned with your prompt &amp; rubric
                                </p>
                                <p className="text-white/45 mt-0.5">
                                    Pull required peer-reviewed articles, primary texts, or class readings before outlining.
                                </p>
                            </div>
                        </button>
                    </li>

                    <li>
                        <button
                            type="button"
                            onClick={() => toggleLocalCheck('synthesizedExternal')}
                            className="w-full text-left flex items-start gap-3 p-2.5 rounded-lg bg-white/[0.02] hover:bg-white/[0.04] border border-white/5"
                        >
                            <span className="text-accent mt-0.5 shrink-0">
                                {checks.synthesizedExternal || isResearchDone ? <Check size={14} /> : <Circle size={14} />}
                            </span>
                            <div>
                                <p className="font-semibold text-white/90">
                                    2. Synthesize overlapping themes &amp; disagreements in an external research notebook
                                </p>
                                <p className="text-white/45 mt-0.5">
                                    In NotebookLM or your own research notes, compare where authors agree, where they clash,
                                    and what tension your thesis will resolve.
                                </p>
                            </div>
                        </button>
                    </li>

                    <li className="flex items-start gap-3 p-2.5 rounded-lg bg-white/[0.02] border border-white/5">
                        <span className="text-accent mt-0.5 shrink-0">
                            {hasLoggedSources || isResearchDone ? <Check size={14} /> : <Circle size={14} />}
                        </span>
                        <div className="flex-1">
                            <p className="font-semibold text-white/90">
                                3. Log your key sources &amp; your own synthesis takeaways below
                                <span className="ml-2 text-[10px] uppercase tracking-wider text-accent">
                                    ({sources.length} logged)
                                </span>
                            </p>
                            <p className="text-white/45 mt-0.5">
                                Record author, title, and a 1–2 sentence note on how each source supports or challenges your argument.
                            </p>
                        </div>
                    </li>
                </ol>

                {/* Milestone Completion Check-Off */}
                <div className="pt-2 border-t border-white/5 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-white/50">
                        {isResearchDone ? (
                            <span className="text-emerald-300 font-semibold">
                                Research &amp; synthesis milestone checked off—you can lock your 4-stage outline once drafted.
                            </span>
                        ) : (
                            <span>
                                Check off your Research milestone when synthesis is complete
                                {researchDueAt ? ` (scheduled ${fmtDateTime(researchDueAt)})` : ''}—required before locking your outline.
                            </span>
                        )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <button
                            type="button"
                            disabled={togglingMilestone}
                            onClick={onToggleResearchDone}
                            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-black uppercase tracking-widest transition-colors disabled:opacity-40 ${
                                isResearchDone
                                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25'
                                    : 'bg-white text-black hover:bg-accent'
                            }`}
                        >
                            {togglingMilestone ? (
                                <Loader2 size={13} className="animate-spin" />
                            ) : (
                                <CheckCircle2 size={13} />
                            )}
                            {isResearchDone ? 'Research Synthesis Complete' : 'Mark Research Synthesis Complete'}
                        </button>
                        {isResearchDone && (
                            <button
                                type="button"
                                onClick={onContinueToOutline}
                                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 hover:border-accent/50 text-xs font-bold uppercase tracking-wider text-accent"
                            >
                                4-Stage Outline <ArrowRight size={13} />
                            </button>
                        )}
                    </div>
                </div>
            </div>

            {/* Source Log (`rc_sources`) */}
            <div className="p-4 rounded-xl bg-white/[0.02] border border-white/10 space-y-3">
                <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                        <BookOpen size={14} className="text-accent" />
                        <p className="text-[10px] font-black uppercase tracking-widest text-white/60">
                            Key Sources Log
                            {assignment.citation_style ? ` · ${assignment.citation_style}` : ''}
                        </p>
                    </div>
                    {!formOpen && (
                        <button
                            type="button"
                            onClick={openAddForm}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-accent hover:text-black text-[11px] font-bold uppercase tracking-wider transition-colors"
                        >
                            <Plus size={12} /> Log source
                        </button>
                    )}
                </div>

                {formOpen && (
                    <form onSubmit={saveSource} className="p-3.5 rounded-xl bg-black/30 border border-white/10 space-y-3">
                        <div className="flex items-center justify-between">
                            <p className="text-[10px] font-bold uppercase tracking-widest text-accent">
                                {editingId ? 'Edit Logged Source' : 'Log Key Source'}
                            </p>
                            <button
                                type="button"
                                onClick={() => {
                                    setFormOpen(false)
                                    setEditingId(null)
                                    setError(null)
                                }}
                                className="text-white/40 hover:text-white"
                                aria-label="Close source form"
                            >
                                <X size={14} />
                            </button>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                            <input
                                required
                                value={form.title}
                                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                                placeholder="Source title *"
                                className={inputClass}
                            />
                            <input
                                value={form.author}
                                onChange={(e) => setForm((f) => ({ ...f, author: e.target.value }))}
                                placeholder="Author(s) (e.g. Smith, J.)"
                                className={inputClass}
                            />
                            <input
                                value={form.container}
                                onChange={(e) => setForm((f) => ({ ...f, container: e.target.value }))}
                                placeholder="Journal, book, or publication"
                                className={inputClass}
                            />
                            <input
                                value={form.published_on}
                                onChange={(e) => setForm((f) => ({ ...f, published_on: e.target.value }))}
                                placeholder="Year or date (e.g. 2024)"
                                className={inputClass}
                            />
                            <input
                                value={form.url}
                                onChange={(e) => setForm((f) => ({ ...f, url: e.target.value }))}
                                placeholder="URL (optional)"
                                className={inputClass}
                            />
                            <input
                                value={form.doi}
                                onChange={(e) => setForm((f) => ({ ...f, doi: e.target.value }))}
                                placeholder="DOI or page range (optional)"
                                className={inputClass}
                            />
                        </div>

                        <textarea
                            rows={2}
                            value={form.notes}
                            onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                            placeholder="Your synthesis takeaway: what key claim, tension, or quote/page does this source contribute?"
                            className={inputClass}
                        />

                        {error && <p className="text-xs text-red-300">{error}</p>}

                        <div className="flex justify-end gap-2">
                            <button
                                type="button"
                                onClick={() => {
                                    setFormOpen(false)
                                    setEditingId(null)
                                }}
                                className="px-3 py-1.5 rounded-lg border border-white/10 text-xs text-white/60 hover:text-white"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={saving}
                                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-white text-black hover:bg-accent text-xs font-black uppercase tracking-widest disabled:opacity-40"
                            >
                                {saving && <Loader2 size={12} className="animate-spin" />}
                                {editingId ? 'Update source' : 'Save source'}
                            </button>
                        </div>
                    </form>
                )}

                {sources.length === 0 ? (
                    <p className="text-xs text-white/35 py-2">
                        No sources logged yet. Add the key sources from your external research notebook so you can map them
                        across your 4-stage outline (Pros &amp; Cons).
                    </p>
                ) : (
                    <ul className="space-y-2">
                        {sources.map((src) => {
                            const tags = (src.cited_in_section_ids ?? [])
                                .map((id) => sectionTagById.get(id))
                                .filter((t): t is string => Boolean(t))
                            return (
                                <li
                                    key={src.id}
                                    className="p-3 rounded-lg bg-white/[0.02] border border-white/5 flex items-start justify-between gap-3"
                                >
                                    <div className="min-w-0 space-y-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <p className="text-xs font-semibold text-white/90">{src.title}</p>
                                            {tags.map((tag) => (
                                                <span
                                                    key={tag}
                                                    className="px-1.5 py-0.5 rounded bg-accent/15 text-accent text-[10px] font-bold"
                                                >
                                                    {tag}
                                                </span>
                                            ))}
                                        </div>
                                        <p className="text-[11px] text-white/45">
                                            {[src.author, src.container, src.published_on, src.doi]
                                                .filter(Boolean)
                                                .join(' · ') || 'No citation metadata added yet'}
                                            {src.url && (
                                                <>
                                                    {' · '}
                                                    <a
                                                        href={src.url}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="text-accent hover:underline"
                                                    >
                                                        Link
                                                    </a>
                                                </>
                                            )}
                                        </p>
                                        {src.notes && <p className="text-xs text-white/65">{src.notes}</p>}
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                        <button
                                            type="button"
                                            onClick={() => openEditForm(src)}
                                            className="p-1.5 text-white/35 hover:text-white"
                                            aria-label={`Edit ${src.title}`}
                                        >
                                            <Pencil size={13} />
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => deleteSource(src.id)}
                                            className="p-1.5 text-white/35 hover:text-red-300"
                                            aria-label={`Delete ${src.title}`}
                                        >
                                            <Trash2 size={13} />
                                        </button>
                                    </div>
                                </li>
                            )
                        })}
                    </ul>
                )}
            </div>
        </div>
    )
}
