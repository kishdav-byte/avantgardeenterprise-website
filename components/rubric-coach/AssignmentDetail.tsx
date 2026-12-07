"use client"

import { useState } from 'react'
import { AlertTriangle, Check, Circle, Loader2, Trash2 } from 'lucide-react'
import {
    ASSIGNMENT_STATUSES,
    CITATION_STYLES,
    type AssignmentWithRelations,
    type CitationStyle,
    type ExtractedRubric,
} from '@/lib/rubric-coach-types'
import { IntakeSourcePicker } from './IntakeSourcePicker'
import { ResearchOutlineWorkspace } from './ResearchOutlineWorkspace'
import { PHASE_LABEL, fmtDateTime, fromLocalInput, inputClass, toLocalInput } from './format'

interface RubricResult {
    rubric: ExtractedRubric
}

export function AssignmentDetail({
    assignment: a,
    onChange,
}: {
    assignment: AssignmentWithRelations
    onChange: () => void
}) {
    const [dueLocal, setDueLocal] = useState(toLocalInput(a.due_at))
    const [buffer, setBuffer] = useState(a.buffer_hours)
    const [busy, setBusy] = useState(false)
    const [message, setMessage] = useState<string | null>(null)
    const [rubricOpen, setRubricOpen] = useState(false)
    const [pendingRubric, setPendingRubric] = useState<ExtractedRubric | null>(null)
    const [topic, setTopic] = useState(a.topic ?? '')
    const [workspaceOpen, setWorkspaceOpen] = useState(a.kind === 'paper' || a.kind === 'project')

    async function patch(body: Record<string, unknown>) {
        setBusy(true)
        setMessage(null)
        const res = await fetch(`/api/rubric-coach/assignments/${a.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        })
        const json = await res.json()
        setBusy(false)
        if (!res.ok) return setMessage(json.error || 'Update failed')
        if (json.compressed) setMessage('Heads up: the window is tight, so milestones were compressed.')
        onChange()
    }

    async function toggleMilestone(id: string, done: boolean) {
        await fetch(`/api/rubric-coach/milestones/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ completed: !done }),
        })
        onChange()
    }

    async function saveRubric() {
        if (!pendingRubric) return
        setBusy(true)
        const res = await fetch(`/api/rubric-coach/assignments/${a.id}/rubric`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                criteria: pendingRubric.criteria,
                topic: topic.trim() || null,
                citation_style: pendingRubric.citation_style ?? a.citation_style ?? null,
            }),
        })
        setBusy(false)
        if (!res.ok) return setMessage((await res.json()).error || 'Rubric save failed')
        setPendingRubric(null)
        setRubricOpen(false)
        onChange()
    }

    async function remove() {
        if (!confirm(`Delete "${a.title}" and its milestones?`)) return
        await fetch(`/api/rubric-coach/assignments/${a.id}`, { method: 'DELETE' })
        onChange()
    }

    const criteria = a.rc_rubric_criteria ?? []
    const nextMilestoneId =
        [...(a.rc_milestones ?? [])]
            .filter((m) => !m.completed_at)
            .sort((x, y) => new Date(x.due_at).getTime() - new Date(y.due_at).getTime() || x.position - y.position)[0]
            ?.id ?? null
    const warnNoBufferPaper = a.kind === 'paper' && buffer === 0

    return (
        <div className="p-4 pt-0 space-y-6 border-t border-white/5 min-w-0">
            {/* Schedule controls — responsive grid prevents RESCHEDULE from overflowing card edge */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_auto] gap-3 pt-4 items-end">
                <label className="min-w-0 text-[10px] uppercase tracking-widest text-white/40">
                    Hard due date
                    <input
                        type="datetime-local"
                        value={dueLocal}
                        onChange={(e) => setDueLocal(e.target.value)}
                        className={`${inputClass} mt-1 min-w-0`}
                    />
                </label>
                <label className="min-w-0 text-[10px] uppercase tracking-widest text-white/40">
                    Finish early by
                    <select
                        value={buffer}
                        onChange={(e) => setBuffer(Number(e.target.value))}
                        className={`${inputClass} mt-1 min-w-0`}
                    >
                        {[0, 24, 48, 72, 96, 120].map((h) => (
                            <option key={h} value={h}>
                                {h === 0 ? 'No buffer' : `${h} hours`}
                            </option>
                        ))}
                    </select>
                </label>
                <button
                    disabled={busy || (dueLocal === toLocalInput(a.due_at) && buffer === a.buffer_hours)}
                    onClick={() => patch({ due_at: fromLocalInput(dueLocal), buffer_hours: buffer })}
                    className="w-full sm:w-auto sm:col-span-2 xl:col-span-1 sm:justify-self-end px-4 py-2 bg-white text-black hover:bg-accent rounded-lg text-xs font-black uppercase tracking-widest whitespace-nowrap disabled:opacity-30"
                >
                    Reschedule
                </button>
            </div>

            {warnNoBufferPaper && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-start gap-2.5 text-xs text-amber-200">
                    <AlertTriangle size={15} className="shrink-0 mt-0.5 text-amber-300" />
                    <span>
                        <strong>No buffer selected on a multi-page paper:</strong> Target completion lands directly on your
                        hard deadline with zero margin for 4-stage outlining (~8–12 pages), section drafting, and rubric
                        self-audit. Choose a 48–72 hour buffer to protect revision time.
                    </span>
                </div>
            )}

            <div className="flex flex-wrap gap-3 items-center">
                <select
                    value={a.status}
                    onChange={(e) => patch({ status: e.target.value })}
                    className={`${inputClass} w-auto`}
                >
                    {ASSIGNMENT_STATUSES.map((s) => (
                        <option key={s} value={s}>
                            {s.replace('_', ' ')}
                        </option>
                    ))}
                </select>
                <select
                    value={a.citation_style ?? ''}
                    onChange={(e) => patch({ citation_style: (e.target.value || null) as CitationStyle | null })}
                    className={`${inputClass} w-auto`}
                >
                    <option value="">Citation style…</option>
                    {CITATION_STYLES.map((s) => (
                        <option key={s} value={s}>
                            {s}
                        </option>
                    ))}
                </select>
                {busy && <Loader2 size={14} className="animate-spin text-accent" />}
                <button onClick={remove} className="ml-auto text-white/30 hover:text-red-300" aria-label="Delete assignment">
                    <Trash2 size={16} />
                </button>
            </div>
            {message && <p className="text-amber-200 text-xs">{message}</p>}

            {/* Milestones */}
            <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-white/40 mb-2">Milestones</p>
                <ul className="space-y-1.5">
                    {(a.rc_milestones ?? []).map((m) => (
                        <li key={m.id}>
                            <button
                                onClick={() => toggleMilestone(m.id, Boolean(m.completed_at))}
                                className={`w-full text-left flex items-center gap-3 p-2 rounded-lg hover:bg-white/[0.03] ${m.completed_at ? 'opacity-50' : ''}`}
                            >
                                <span className="text-accent shrink-0">
                                    {m.completed_at ? <Check size={14} /> : <Circle size={14} />}
                                </span>
                                <span className={`flex-1 min-w-0 text-sm flex flex-wrap items-center gap-2 ${m.completed_at ? 'line-through' : ''}`}>
                                    <span>{m.title}</span>
                                    {!m.completed_at && m.id === nextMilestoneId && (
                                        <span className="px-1.5 py-0.5 rounded bg-accent/15 text-accent text-[9px] font-black uppercase tracking-wider">
                                            Next up
                                        </span>
                                    )}
                                </span>
                                <span className="text-[10px] uppercase text-white/30 shrink-0">{PHASE_LABEL[m.phase]}</span>
                                <span
                                    className={`text-[10px] w-32 text-right shrink-0 ${
                                        m.completed_at
                                            ? 'text-emerald-300 font-bold uppercase tracking-wider'
                                            : 'text-white/40'
                                    }`}
                                >
                                    {m.completed_at ? 'Done' : fmtDateTime(m.due_at)}
                                </span>
                            </button>
                        </li>
                    ))}
                </ul>
            </div>

            {/* Rubric */}
            <div>
                <div className="flex items-center justify-between mb-2">
                    <p className="text-[10px] font-black uppercase tracking-widest text-white/40">
                        Rubric {a.topic ? `· Topic: ${a.topic}` : ''}
                    </p>
                    <button
                        onClick={() => setRubricOpen((v) => !v)}
                        className="text-[10px] font-bold uppercase tracking-widest text-accent"
                    >
                        {criteria.length ? 'Replace rubric' : 'Add rubric'}
                    </button>
                </div>

                {criteria.length > 0 && (
                    <ul className="space-y-2">
                        {criteria.map((c) => (
                            <li key={c.id} className="p-3 rounded-lg bg-white/[0.02] border border-white/5">
                                <div className="flex justify-between gap-3">
                                    <p className="text-sm font-semibold">{c.name}</p>
                                    <p className="text-xs text-accent whitespace-nowrap">
                                        {c.weight_pct != null ? `${c.weight_pct}%` : c.points != null ? `${c.points} pts` : ''}
                                    </p>
                                </div>
                                {c.plain_language && <p className="text-xs text-white/50 mt-1">{c.plain_language}</p>}
                            </li>
                        ))}
                    </ul>
                )}

                {rubricOpen && (
                    <div className="mt-3 p-4 rounded-xl border border-white/10 space-y-4">
                        <IntakeSourcePicker<RubricResult> mode="rubric" onResult={(r) => setPendingRubric(r.rubric)} />
                        {pendingRubric && (
                            <div className="space-y-3">
                                <p className="text-xs text-white/50">
                                    Found {pendingRubric.criteria.length} criteria
                                    {pendingRubric.citation_style ? ` · ${pendingRubric.citation_style}` : ''}. Review, then save.
                                </p>
                                <ul className="space-y-1 text-xs">
                                    {pendingRubric.criteria.map((c, i) => (
                                        <li key={i} className="flex justify-between gap-2">
                                            <span>{c.name}</span>
                                            <span className="text-accent">
                                                {c.weight_pct != null ? `${c.weight_pct}%` : c.points != null ? `${c.points} pts` : ''}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                                {pendingRubric.topic_options.length > 0 ? (
                                    <select value={topic} onChange={(e) => setTopic(e.target.value)} className={inputClass}>
                                        <option value="">Choose your topic…</option>
                                        {pendingRubric.topic_options.map((t) => (
                                            <option key={t} value={t}>
                                                {t}
                                            </option>
                                        ))}
                                    </select>
                                ) : (
                                    <input
                                        value={topic}
                                        onChange={(e) => setTopic(e.target.value)}
                                        placeholder="Your topic (optional)"
                                        className={inputClass}
                                    />
                                )}
                                {pendingRubric.warnings.map((w, i) => (
                                    <p key={i} className="text-amber-200 text-xs">• {w}</p>
                                ))}
                                <button
                                    onClick={saveRubric}
                                    disabled={busy}
                                    className="px-5 py-2.5 bg-white text-black hover:bg-accent rounded-lg text-xs font-black uppercase tracking-widest disabled:opacity-40"
                                >
                                    Save rubric
                                </button>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* Guided Writing & Outline Workspace */}
            {workspaceOpen ? (
                <ResearchOutlineWorkspace assignment={a} onAssignmentChange={onChange} />
            ) : (
                <div className="pt-3 border-t border-white/5 flex items-center justify-between">
                    <p className="text-[10px] font-black uppercase tracking-widest text-white/40">
                        Guided Writing &amp; Outline Workspace
                    </p>
                    <button
                        type="button"
                        onClick={() => setWorkspaceOpen(true)}
                        className="text-[10px] font-bold uppercase tracking-widest text-accent"
                    >
                        Open workspace
                    </button>
                </div>
            )}
        </div>
    )
}
