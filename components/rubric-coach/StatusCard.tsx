"use client"

import { AlertTriangle, CheckCircle2, Clock, Sun } from 'lucide-react'
import type { RcStatusPayload, WeekendRiskLevel } from '@/lib/rubric-coach-types'
import { fmtDateTime, relative } from './format'

const RISK_STYLE: Record<WeekendRiskLevel, string> = {
    clear: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
    light: 'text-sky-300 bg-sky-500/10 border-sky-500/20',
    moderate: 'text-amber-300 bg-amber-500/10 border-amber-500/20',
    high: 'text-red-300 bg-red-500/10 border-red-500/20',
}

export function StatusCard({ status }: { status: RcStatusPayload | null }) {
    if (!status) return null
    const risk = status.weekend_risk

    return (
        <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-6 rounded-2xl bg-white/[0.02] border border-white/5">
                <p className="text-[10px] font-black uppercase tracking-widest text-white/40 mb-3">Progress</p>
                <div className="flex items-end gap-2 mb-3">
                    <span className="text-4xl font-black">{status.progress.percent}%</span>
                    <span className="text-white/40 text-xs mb-1">
                        {status.progress.milestones_done}/{status.progress.milestones_total} milestones
                    </span>
                </div>
                <div className="h-1.5 bg-white/5 rounded-full overflow-hidden">
                    <div className="h-full bg-accent" style={{ width: `${status.progress.percent}%` }} />
                </div>
                <p className="text-white/40 text-xs mt-3">{status.progress.active_assignments} active assignments</p>
            </div>

            <div className="p-6 rounded-2xl bg-white/[0.02] border border-white/5">
                <p className="text-[10px] font-black uppercase tracking-widest text-white/40 mb-3 flex items-center gap-2">
                    <Clock size={12} /> Next up
                </p>
                {status.next_up ? (
                    <>
                        <p className="font-bold leading-snug">{status.next_up.title}</p>
                        <p className="text-white/50 text-sm">{status.next_up.assignment_title}</p>
                        <p className="text-accent text-xs mt-2">
                            {fmtDateTime(status.next_up.due_at)} · {relative(status.next_up.due_at)}
                        </p>
                    </>
                ) : (
                    <p className="text-white/40 text-sm flex items-center gap-2">
                        <CheckCircle2 size={14} /> Nothing scheduled
                    </p>
                )}
                {status.overdue.length > 0 && (
                    <p className="text-red-300 text-xs mt-3 flex items-center gap-1">
                        <AlertTriangle size={12} /> {status.overdue.length} overdue
                    </p>
                )}
            </div>

            <div className={`p-6 rounded-2xl border ${RISK_STYLE[risk.level]}`}>
                <p className="text-[10px] font-black uppercase tracking-widest mb-3 flex items-center gap-2">
                    <Sun size={12} /> Weekend / free-time risk
                </p>
                <p className="text-2xl font-black uppercase mb-2">{risk.level}</p>
                <p className="text-xs opacity-80 leading-relaxed">{risk.reason}</p>
            </div>
        </section>
    )
}
