"use client"

import { useEffect, useMemo, useState } from 'react'
import { Check, Circle } from 'lucide-react'
import type { AssignmentWithRelations } from '@/lib/rubric-coach-types'
import { PHASE_LABEL, fmtDay, relative } from './format'

interface AgendaRow {
    id: string
    title: string
    assignmentTitle: string
    dueAt: string
    phase: string
    done: boolean
    isDeadline?: boolean
}

export function MilestoneAgenda({
    assignments,
    onChange,
}: {
    assignments: AssignmentWithRelations[]
    onChange: () => void
}) {
    const [busy, setBusy] = useState<string | null>(null)
    const [now, setNow] = useState(() => Date.now())

    useEffect(() => {
        const id = setInterval(() => setNow(Date.now()), 60_000)
        return () => clearInterval(id)
    }, [])

    const { days, earliestIncompleteId } = useMemo(() => {
        const horizon = now + 14 * 86_400_000
        const rows: AgendaRow[] = []
        const allOpen: { id: string; dueMs: number; position: number }[] = []

        for (const a of assignments) {
            if (a.status === 'submitted' || a.status === 'graded') continue
            for (const m of a.rc_milestones ?? []) {
                const t = new Date(m.due_at).getTime()
                if (!m.completed_at) {
                    allOpen.push({ id: m.id, dueMs: t, position: m.position })
                }
                if (t <= horizon && (!m.completed_at || t > now - 86_400_000)) {
                    rows.push({
                        id: m.id,
                        title: m.title,
                        assignmentTitle: a.title,
                        dueAt: m.due_at,
                        phase: m.phase,
                        done: Boolean(m.completed_at),
                    })
                }
            }
            if (new Date(a.due_at).getTime() <= horizon) {
                rows.push({
                    id: `due-${a.id}`,
                    title: 'Hard deadline',
                    assignmentTitle: a.title,
                    dueAt: a.due_at,
                    phase: 'submit',
                    done: false,
                    isDeadline: true,
                })
            }
        }

        allOpen.sort((x, y) => x.dueMs - y.dueMs || x.position - y.position)
        rows.sort((x, y) => new Date(x.dueAt).getTime() - new Date(y.dueAt).getTime())
        const grouped = new Map<string, AgendaRow[]>()
        for (const r of rows) {
            const key = new Date(r.dueAt).getTime() < now && !r.done ? 'Overdue' : fmtDay(r.dueAt)
            grouped.set(key, [...(grouped.get(key) ?? []), r])
        }
        return {
            days: Array.from(grouped.entries()),
            earliestIncompleteId: allOpen[0]?.id ?? null,
        }
    }, [assignments, now])

    async function toggle(row: AgendaRow) {
        if (row.isDeadline) return
        setBusy(row.id)
        await fetch(`/api/rubric-coach/milestones/${row.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ completed: !row.done }),
        })
        setBusy(null)
        onChange()
    }

    return (
        <section className="p-6 rounded-2xl bg-white/[0.02] border border-white/5">
            <h2 className="text-[11px] font-black uppercase tracking-[0.3em] text-white/60 mb-6">Next 14 days</h2>
            {days.length === 0 ? (
                <p className="text-white/40 text-sm">No milestones yet. Add a syllabus to generate your plan.</p>
            ) : (
                <div className="space-y-6">
                    {days.map(([day, rows]) => (
                        <div key={day}>
                            <p
                                className={`text-[10px] font-black uppercase tracking-widest mb-2 ${day === 'Overdue' ? 'text-red-300' : 'text-accent'}`}
                            >
                                {day}
                            </p>
                            <ul className="space-y-2">
                                {rows.map((r) => (
                                    <li key={r.id}>
                                        <button
                                            onClick={() => toggle(r)}
                                            disabled={busy === r.id || r.isDeadline}
                                            className={`w-full text-left flex gap-3 items-start p-3 rounded-xl border transition-colors ${
                                                r.isDeadline
                                                    ? 'border-red-500/20 bg-red-500/5 cursor-default'
                                                    : 'border-white/5 hover:border-accent/30'
                                            } ${r.done ? 'opacity-50' : ''}`}
                                        >
                                            <span className="mt-0.5 text-accent">
                                                {r.done ? <Check size={16} /> : <Circle size={16} />}
                                            </span>
                                            <span className="flex-1 min-w-0">
                                                <span className="flex flex-wrap items-center gap-2">
                                                    <span className={`text-sm font-semibold ${r.done ? 'line-through' : ''}`}>
                                                        {r.title}
                                                    </span>
                                                    {!r.done && !r.isDeadline && r.id === earliestIncompleteId && (
                                                        <span className="px-1.5 py-0.5 rounded bg-accent/15 text-accent text-[9px] font-black uppercase tracking-wider">
                                                            Next up
                                                        </span>
                                                    )}
                                                </span>
                                                <span className="block text-xs text-white/40 truncate">
                                                    {r.assignmentTitle} · {PHASE_LABEL[r.phase] ?? r.phase}
                                                </span>
                                            </span>
                                            <span
                                                className={`text-[10px] whitespace-nowrap ${
                                                    r.done
                                                        ? 'text-emerald-300 font-bold uppercase tracking-wider'
                                                        : 'text-white/40'
                                                }`}
                                            >
                                                {r.done ? 'Done' : relative(r.dueAt)}
                                            </span>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    ))}
                </div>
            )}
        </section>
    )
}
