"use client"

import { useState } from 'react'
import { ChevronDown, ChevronRight, Plus } from 'lucide-react'
import type { AssignmentWithRelations } from '@/lib/rubric-coach-types'
import { AssignmentDetail } from './AssignmentDetail'
import { fmtDateTime, relative } from './format'

export function AssignmentList({
    assignments,
    onChange,
    onAdd,
}: {
    assignments: AssignmentWithRelations[]
    onChange: () => void
    onAdd: () => void
}) {
    const [openId, setOpenId] = useState<string | null>(null)

    return (
        <section className="p-6 rounded-2xl bg-white/[0.02] border border-white/5">
            <h2 className="text-[11px] font-black uppercase tracking-[0.3em] text-white/60 mb-6">Assignments</h2>
            {assignments.length === 0 ? (
                <button
                    onClick={onAdd}
                    className="w-full p-10 border border-dashed border-white/10 rounded-xl text-white/40 hover:border-accent/40 text-sm flex flex-col items-center gap-2"
                >
                    <Plus size={20} /> Snap or paste your syllabus to get started
                </button>
            ) : (
                <ul className="space-y-3">
                    {assignments.map((a) => {
                        const ms = a.rc_milestones ?? []
                        const done = ms.filter((m) => m.completed_at).length
                        const pct = ms.length ? Math.round((done / ms.length) * 100) : 0
                        const open = openId === a.id
                        const finished = a.status === 'submitted' || a.status === 'graded'
                        return (
                            <li key={a.id} className="rounded-xl border border-white/5 overflow-hidden">
                                <button
                                    onClick={() => setOpenId(open ? null : a.id)}
                                    className={`w-full text-left p-4 flex items-center gap-3 hover:bg-white/[0.02] ${finished ? 'opacity-50' : ''}`}
                                >
                                    {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                                    <div className="flex-1 min-w-0">
                                        <p className="font-semibold truncate">{a.title}</p>
                                        <p className="text-xs text-white/40 truncate">
                                            {a.rc_courses?.name ? `${a.rc_courses.name} · ` : ''}
                                            {a.kind} · target {fmtDateTime(a.target_at)}
                                        </p>
                                    </div>
                                    <div className="text-right shrink-0">
                                        <p className={`text-xs font-bold ${finished ? 'text-emerald-300' : 'text-accent'}`}>
                                            {finished ? 'Done' : relative(a.due_at)}
                                        </p>
                                        <div className="w-20 h-1 bg-white/5 rounded-full mt-1.5 overflow-hidden">
                                            <div className="h-full bg-accent" style={{ width: `${pct}%` }} />
                                        </div>
                                    </div>
                                </button>
                                {open && <AssignmentDetail assignment={a} onChange={onChange} />}
                            </li>
                        )
                    })}
                </ul>
            )}
        </section>
    )
}
