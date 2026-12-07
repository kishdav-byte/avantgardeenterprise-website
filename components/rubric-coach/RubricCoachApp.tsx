"use client"

import { useCallback, useEffect, useState } from 'react'
import { CalendarPlus, Loader2, Plus } from 'lucide-react'
import type { AssignmentWithRelations, RcCourse, RcStatusPayload } from '@/lib/rubric-coach-types'
import { StatusCard } from './StatusCard'
import { IntakeWizard } from './IntakeWizard'
import { MilestoneAgenda } from './MilestoneAgenda'
import { AssignmentList } from './AssignmentList'
import { CalendarSubscribe } from './CalendarSubscribe'

export function RubricCoachApp() {
    const [assignments, setAssignments] = useState<AssignmentWithRelations[]>([])
    const [courses, setCourses] = useState<RcCourse[]>([])
    const [status, setStatus] = useState<RcStatusPayload | null>(null)
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState<string | null>(null)
    const [showIntake, setShowIntake] = useState(false)
    const [showCalendar, setShowCalendar] = useState(false)

    const refresh = useCallback(async () => {
        try {
            const [aRes, sRes] = await Promise.all([
                fetch('/api/rubric-coach/assignments'),
                fetch('/api/rubric-coach/status'),
            ])
            if (!aRes.ok) throw new Error((await aRes.json()).error || 'Failed to load assignments')
            const aJson = await aRes.json()
            setAssignments(aJson.assignments)
            setCourses(aJson.courses)
            if (sRes.ok) setStatus(await sRes.json())
            setError(null)
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Failed to load')
        } finally {
            setLoading(false)
        }
    }, [])

    useEffect(() => {
        // Persist the browser timezone so date-only due dates and weekend windows are local.
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
        fetch('/api/rubric-coach/profile', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ timezone: tz }),
        }).finally(refresh)
    }, [refresh])

    return (
        <div className="space-y-10">
            <header className="flex flex-col md:flex-row md:items-end md:justify-between gap-6">
                <div>
                    <p className="text-accent text-[11px] font-bold uppercase tracking-[0.4em] mb-2">
                        Pacing // Outlining // Rubric Audit
                    </p>
                    <h1 className="text-5xl md:text-6xl font-black tracking-tighter uppercase">
                        Rubric <span className="text-accent">Coach</span>
                    </h1>
                    <p className="text-white/40 text-sm mt-3 max-w-xl">
                        Guides your process—never writes your paper. Targets land 2–3 days before hard deadlines.
                    </p>
                </div>
                <div className="flex flex-wrap gap-3">
                    <button
                        onClick={() => setShowCalendar((v) => !v)}
                        className="inline-flex items-center gap-2 px-5 py-3 border border-white/10 hover:border-accent/40 rounded-xl text-xs font-bold uppercase tracking-widest"
                    >
                        <CalendarPlus size={16} /> Calendar & Siri
                    </button>
                    <button
                        onClick={() => setShowIntake(true)}
                        className="inline-flex items-center gap-2 px-5 py-3 bg-white text-black hover:bg-accent rounded-xl text-xs font-black uppercase tracking-widest transition-colors"
                    >
                        <Plus size={16} /> Add syllabus / assignments
                    </button>
                </div>
            </header>

            {error && (
                <div className="p-4 rounded-xl border border-red-500/30 bg-red-500/10 text-red-300 text-sm">{error}</div>
            )}

            {showCalendar && <CalendarSubscribe />}

            {loading ? (
                <div className="flex justify-center py-24">
                    <Loader2 className="w-8 h-8 animate-spin text-accent" />
                </div>
            ) : (
                <>
                    <StatusCard status={status} />
                    <div className="grid grid-cols-1 lg:grid-cols-5 gap-8">
                        <div className="lg:col-span-2">
                            <MilestoneAgenda assignments={assignments} onChange={refresh} />
                        </div>
                        <div className="lg:col-span-3">
                            <AssignmentList
                                assignments={assignments}
                                onChange={refresh}
                                onAdd={() => setShowIntake(true)}
                            />
                        </div>
                    </div>
                </>
            )}

            {showIntake && (
                <IntakeWizard
                    courses={courses}
                    onClose={() => setShowIntake(false)}
                    onSaved={() => {
                        setShowIntake(false)
                        refresh()
                    }}
                />
            )}
        </div>
    )
}
