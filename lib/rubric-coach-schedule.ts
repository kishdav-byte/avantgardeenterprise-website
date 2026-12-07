import type { AssignmentKind, MilestonePhase } from './rubric-coach-types'
import { DEFAULT_BUFFER_HOURS } from './rubric-coach-types'

/**
 * Reverse scheduler for Rubric Coach.
 *
 * Given a hard due date and a buffer, computes a target completion date
 * (due - buffer) and distributes process milestones backward from it across
 * the available window. Pure + deterministic so it can be unit-tested and used
 * on both client (preview) and server (persist).
 */

export interface PlannedMilestone {
    phase: MilestonePhase
    title: string
    due_at: string
    est_minutes: number
    position: number
}

export interface SchedulePlan {
    target_at: string
    milestones: PlannedMilestone[]
    /** True if the window was too short for the ideal plan (milestones squeezed or clamped to now). */
    compressed: boolean
    /** True if the target date has already passed. */
    past_target: boolean
}

interface PhaseSpec {
    phase: MilestonePhase
    title: string
    /** Cumulative fraction of the window at which this milestone is due (0..1). */
    endFraction: number
    est_minutes: number
}

const PAPER_PHASES: PhaseSpec[] = [
    { phase: 'rubric_lock', title: 'Lock rubric & topic', endFraction: 0.1, est_minutes: 45 },
    { phase: 'research', title: 'Research & log sources', endFraction: 0.35, est_minutes: 180 },
    { phase: 'outline', title: 'Build guided outline', endFraction: 0.55, est_minutes: 120 },
    { phase: 'drafting', title: 'Draft all sections', endFraction: 0.9, est_minutes: 300 },
    { phase: 'self_audit', title: 'Rubric self-audit & revise (target done)', endFraction: 1, est_minutes: 90 },
]

const PROJECT_PHASES: PhaseSpec[] = [
    { phase: 'rubric_lock', title: 'Lock requirements & scope', endFraction: 0.1, est_minutes: 45 },
    { phase: 'research', title: 'Gather materials & sources', endFraction: 0.35, est_minutes: 150 },
    { phase: 'outline', title: 'Plan structure', endFraction: 0.5, est_minutes: 90 },
    { phase: 'drafting', title: 'Build the project', endFraction: 0.9, est_minutes: 360 },
    { phase: 'self_audit', title: 'Rubric self-audit & polish (target done)', endFraction: 1, est_minutes: 90 },
]

const EXAM_PHASES: PhaseSpec[] = [
    { phase: 'rubric_lock', title: 'Map exam topics & weights', endFraction: 0.15, est_minutes: 45 },
    { phase: 'study', title: 'Study block 1: core concepts', endFraction: 0.45, est_minutes: 120 },
    { phase: 'study', title: 'Study block 2: practice problems', endFraction: 0.75, est_minutes: 120 },
    { phase: 'self_audit', title: 'Self-test & close gaps (target done)', endFraction: 1, est_minutes: 90 },
]

const QUIZ_PHASES: PhaseSpec[] = [
    { phase: 'study', title: 'Review material', endFraction: 0.6, est_minutes: 60 },
    { phase: 'self_audit', title: 'Quick self-quiz (target done)', endFraction: 1, est_minutes: 30 },
]

const SIMPLE_PHASES: PhaseSpec[] = [
    { phase: 'drafting', title: 'Complete work (target done)', endFraction: 1, est_minutes: 60 },
]

export function phasesForKind(kind: AssignmentKind): PhaseSpec[] {
    switch (kind) {
        case 'paper':
            return PAPER_PHASES
        case 'project':
            return PROJECT_PHASES
        case 'exam':
            return EXAM_PHASES
        case 'quiz':
            return QUIZ_PHASES
        default:
            return SIMPLE_PHASES
    }
}

/** Ideal minimum window (hours between now and target) before a plan is "compressed". */
const IDEAL_WINDOW_HOURS: Record<AssignmentKind, number> = {
    paper: 24 * 10,
    project: 24 * 10,
    exam: 24 * 5,
    quiz: 24 * 2,
    homework: 24,
    other: 24,
}

const HOUR = 3_600_000

export function defaultBufferFor(kind: AssignmentKind): number {
    return DEFAULT_BUFFER_HOURS[kind] ?? 48
}

export function computeTargetAt(dueAt: Date, bufferHours: number): Date {
    return new Date(dueAt.getTime() - bufferHours * HOUR)
}

/** Round a date to the top of the hour (keeps calendar events tidy). */
function roundToHour(d: Date): Date {
    const r = new Date(d.getTime())
    if (r.getUTCMinutes() >= 30) r.setUTCHours(r.getUTCHours() + 1)
    r.setUTCMinutes(0, 0, 0)
    return r
}

export interface BuildScheduleInput {
    kind: AssignmentKind
    dueAt: Date | string
    bufferHours?: number
    /** Planning start (defaults to now). */
    now?: Date
    /** Phases already completed — excluded from regeneration. */
    skipPhases?: MilestonePhase[]
}

export function buildSchedule(input: BuildScheduleInput): SchedulePlan {
    const now = input.now ?? new Date()
    const dueAt = typeof input.dueAt === 'string' ? new Date(input.dueAt) : input.dueAt
    if (Number.isNaN(dueAt.getTime())) throw new Error('Invalid due date')

    const bufferHours = input.bufferHours ?? defaultBufferFor(input.kind)
    let target = computeTargetAt(dueAt, bufferHours)
    const pastTarget = target.getTime() <= now.getTime()

    // If the buffer already passed, aim for the midpoint between now and due (or due itself).
    if (pastTarget) {
        const remaining = dueAt.getTime() - now.getTime()
        target = remaining > 2 * HOUR ? new Date(now.getTime() + remaining / 2) : dueAt
    }

    const windowMs = Math.max(target.getTime() - now.getTime(), 0)
    const compressed = pastTarget || windowMs < IDEAL_WINDOW_HOURS[input.kind] * HOUR

    const skip = new Set(input.skipPhases ?? [])
    const specs = phasesForKind(input.kind)
    const milestones: PlannedMilestone[] = []

    specs.forEach((spec, idx) => {
        if (skip.has(spec.phase) && spec.phase !== 'study') return
        let at = new Date(now.getTime() + windowMs * spec.endFraction)
        // Final milestone lands exactly on target; others rounded to the hour but never past target.
        at = idx === specs.length - 1 ? target : roundToHour(at)
        if (at.getTime() > target.getTime()) at = target
        if (at.getTime() < now.getTime()) at = now
        milestones.push({
            phase: spec.phase,
            title: spec.title,
            due_at: at.toISOString(),
            est_minutes: spec.est_minutes,
            position: idx,
        })
    })

    return {
        target_at: computeTargetAt(dueAt, bufferHours).toISOString(),
        milestones,
        compressed,
        past_target: pastTarget,
    }
}
