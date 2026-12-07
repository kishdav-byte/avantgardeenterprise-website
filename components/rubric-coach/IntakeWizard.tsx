"use client"

import { useState } from 'react'
import { Loader2, Plus, Trash2, X } from 'lucide-react'
import {
    ASSIGNMENT_KINDS,
    DEFAULT_BUFFER_HOURS,
    type AssignmentKind,
    type IntakeSource,
    type RcCourse,
} from '@/lib/rubric-coach-types'
import { IntakeSourcePicker } from './IntakeSourcePicker'
import { fromLocalInput, inputClass, toLocalInput } from './format'

interface DraftItem {
    key: string
    title: string
    kind: AssignmentKind
    dueLocal: string
    points: string
    weight_pct: string
    buffer_hours: number
    description: string | null
}

interface SyllabusResult {
    source: IntakeSource
    course: { name?: string | null; term?: string | null; instructor?: string | null } | null
    items: {
        title: string
        kind: AssignmentKind
        due_at: string | null
        points: number | null
        weight_pct: number | null
        description: string | null
        buffer_hours: number
    }[]
    warnings: string[]
}

let keySeq = 0
const newKey = () => `k${++keySeq}`

function blankItem(): DraftItem {
    return {
        key: newKey(),
        title: '',
        kind: 'paper',
        dueLocal: '',
        points: '',
        weight_pct: '',
        buffer_hours: DEFAULT_BUFFER_HOURS.paper,
        description: null,
    }
}

export function IntakeWizard({
    courses,
    onClose,
    onSaved,
}: {
    courses: RcCourse[]
    onClose: () => void
    onSaved: () => void
}) {
    const [items, setItems] = useState<DraftItem[]>([])
    const [source, setSource] = useState<IntakeSource>('manual')
    const [warnings, setWarnings] = useState<string[]>([])
    const [courseId, setCourseId] = useState<string>('')
    const [courseName, setCourseName] = useState('')
    const [courseTerm, setCourseTerm] = useState('')
    const [level, setLevel] = useState<'high_school' | 'college'>('college')
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)

    function onExtracted(r: SyllabusResult) {
        setSource(r.source)
        setWarnings(r.warnings ?? [])
        if (r.course?.name && !courseId) setCourseName(r.course.name)
        if (r.course?.term) setCourseTerm(r.course.term)
        setItems((prev) => [
            ...prev,
            ...r.items.map((i) => ({
                key: newKey(),
                title: i.title,
                kind: i.kind,
                dueLocal: toLocalInput(i.due_at),
                points: i.points?.toString() ?? '',
                weight_pct: i.weight_pct?.toString() ?? '',
                buffer_hours: i.buffer_hours,
                description: i.description,
            })),
        ])
    }

    function update(key: string, patch: Partial<DraftItem>) {
        setItems((prev) =>
            prev.map((i) => {
                if (i.key !== key) return i
                const next = { ...i, ...patch }
                // Changing kind resets buffer to that kind's default unless user customised it.
                if (patch.kind && i.buffer_hours === DEFAULT_BUFFER_HOURS[i.kind]) {
                    next.buffer_hours = DEFAULT_BUFFER_HOURS[patch.kind]
                }
                return next
            })
        )
    }

    async function save() {
        setError(null)
        const invalid = items.find((i) => !i.title.trim() || !fromLocalInput(i.dueLocal))
        if (invalid) {
            setError('Every item needs a title and due date.')
            return
        }
        const num = (v: string) => (v.trim() === '' || Number.isNaN(Number(v)) ? null : Number(v))
        setSaving(true)
        try {
            const res = await fetch('/api/rubric-coach/assignments', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    intake_source: source,
                    course: courseId
                        ? { id: courseId }
                        : courseName.trim()
                          ? { name: courseName.trim(), term: courseTerm || null, level }
                          : null,
                    items: items.map((i) => ({
                        title: i.title.trim(),
                        kind: i.kind,
                        due_at: fromLocalInput(i.dueLocal),
                        points: num(i.points),
                        weight_pct: num(i.weight_pct),
                        description: i.description,
                        buffer_hours: i.buffer_hours,
                    })),
                }),
            })
            const json = await res.json()
            if (!res.ok) throw new Error(json.error || 'Save failed')
            onSaved()
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Save failed')
        } finally {
            setSaving(false)
        }
    }

    return (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-start md:items-center justify-center p-4 overflow-y-auto">
            <div className="w-full max-w-4xl bg-background border border-white/10 rounded-3xl p-6 md:p-8 my-8">
                <div className="flex items-start justify-between mb-6">
                    <div>
                        <p className="text-accent text-[10px] font-black uppercase tracking-[0.3em] mb-1">Syllabus intake</p>
                        <h2 className="text-2xl font-black uppercase tracking-tight">Add course schedule</h2>
                        <p className="text-white/40 text-xs mt-1">
                            Snap, upload, or paste—then review every date before saving.
                        </p>
                    </div>
                    <button onClick={onClose} aria-label="Close" className="text-white/40 hover:text-white">
                        <X size={20} />
                    </button>
                </div>

                <IntakeSourcePicker<SyllabusResult> mode="syllabus" onResult={onExtracted} />

                <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mt-8">
                    <select value={courseId} onChange={(e) => setCourseId(e.target.value)} className={inputClass}>
                        <option value="">New course…</option>
                        {courses.map((c) => (
                            <option key={c.id} value={c.id}>
                                {c.name}
                            </option>
                        ))}
                    </select>
                    {!courseId && (
                        <>
                            <input
                                value={courseName}
                                onChange={(e) => setCourseName(e.target.value)}
                                placeholder="Course name"
                                className={inputClass}
                            />
                            <input
                                value={courseTerm}
                                onChange={(e) => setCourseTerm(e.target.value)}
                                placeholder="Term (e.g. Spring 2027)"
                                className={inputClass}
                            />
                            <select
                                value={level}
                                onChange={(e) => setLevel(e.target.value as 'high_school' | 'college')}
                                className={inputClass}
                            >
                                <option value="college">College</option>
                                <option value="high_school">High school</option>
                            </select>
                        </>
                    )}
                </div>

                {warnings.length > 0 && (
                    <ul className="mt-4 p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-200 text-xs space-y-1">
                        {warnings.map((w, i) => (
                            <li key={i}>• {w}</li>
                        ))}
                    </ul>
                )}

                <div className="mt-6 space-y-3">
                    {items.map((i) => (
                        <div
                            key={i.key}
                            className="grid grid-cols-2 md:grid-cols-12 gap-2 p-3 rounded-xl border border-white/5 bg-white/[0.02]"
                        >
                            <input
                                value={i.title}
                                onChange={(e) => update(i.key, { title: e.target.value })}
                                placeholder="Title"
                                className={`${inputClass} col-span-2 md:col-span-4`}
                            />
                            <select
                                value={i.kind}
                                onChange={(e) => update(i.key, { kind: e.target.value as AssignmentKind })}
                                className={`${inputClass} md:col-span-2`}
                            >
                                {ASSIGNMENT_KINDS.map((k) => (
                                    <option key={k} value={k}>
                                        {k}
                                    </option>
                                ))}
                            </select>
                            <input
                                type="datetime-local"
                                value={i.dueLocal}
                                onChange={(e) => update(i.key, { dueLocal: e.target.value })}
                                className={`${inputClass} md:col-span-3 ${!i.dueLocal ? 'border-amber-500/50' : ''}`}
                            />
                            <input
                                value={i.weight_pct}
                                onChange={(e) => update(i.key, { weight_pct: e.target.value })}
                                placeholder="Weight %"
                                inputMode="decimal"
                                className={`${inputClass} md:col-span-1`}
                            />
                            <select
                                value={i.buffer_hours}
                                onChange={(e) => update(i.key, { buffer_hours: Number(e.target.value) })}
                                title="Finish this many hours before the hard due date"
                                className={`${inputClass} md:col-span-1`}
                            >
                                {[0, 24, 48, 72, 96, 120].map((h) => (
                                    <option key={h} value={h}>
                                        {h === 0 ? 'No buffer' : `${h / 24}d early`}
                                    </option>
                                ))}
                            </select>
                            <button
                                onClick={() => setItems((prev) => prev.filter((x) => x.key !== i.key))}
                                className="flex items-center justify-center text-white/30 hover:text-red-300 md:col-span-1"
                                aria-label="Remove"
                            >
                                <Trash2 size={16} />
                            </button>
                        </div>
                    ))}
                    {items.some((i) => i.kind === 'paper' && i.buffer_hours === 0) && (
                        <p className="text-xs text-amber-200 bg-amber-500/10 border border-amber-500/25 rounded-lg p-2.5">
                            Heads up: choosing &ldquo;No buffer&rdquo; on a multi-page paper leaves zero margin before the hard
                            deadline for outlining, drafting, and rubric self-audit (48–72h buffer recommended).
                        </p>
                    )}
                    <button
                        onClick={() => setItems((prev) => [...prev, blankItem()])}
                        className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-accent"
                    >
                        <Plus size={14} /> Add item manually
                    </button>
                </div>

                {error && <p className="text-red-300 text-sm mt-4">{error}</p>}

                <div className="flex justify-end gap-3 mt-8">
                    <button onClick={onClose} className="px-5 py-3 text-xs font-bold uppercase tracking-widest text-white/50">
                        Cancel
                    </button>
                    <button
                        onClick={save}
                        disabled={saving || items.length === 0}
                        className="inline-flex items-center gap-2 px-6 py-3 bg-white text-black hover:bg-accent rounded-xl text-xs font-black uppercase tracking-widest disabled:opacity-40"
                    >
                        {saving && <Loader2 size={14} className="animate-spin" />}
                        Save {items.length || ''} & build plan
                    </button>
                </div>
            </div>
        </div>
    )
}
