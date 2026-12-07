// Server-only module: import exclusively from route handlers (uses crypto + admin client).
import { createHash, randomBytes } from 'crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createServerSupabase, createAdminSupabase } from '@/lib/supabaseServer'
import { buildSchedule } from '@/lib/rubric-coach-schedule'
import {
    OUTLINE_BLOCK_SPECS,
    type AssignmentKind,
    type MilestonePhase,
    type RcAssignment,
    type RcMilestone,
    type RcOutlineSection,
    type RcStatusItem,
    type RcStatusPayload,
    type WeekendRiskLevel,
} from '@/lib/rubric-coach-types'

// -----------------------------------------------------------------------------
// Calendar / status tokens
// -----------------------------------------------------------------------------
export function generateCalendarToken(): string {
    return randomBytes(32).toString('base64url')
}

export function hashCalendarToken(token: string): string {
    return createHash('sha256').update(token).digest('hex')
}

/**
 * Resolve a user from a calendar token. Uses the admin client (no cookies are
 * available to calendar apps / Siri), and every subsequent query MUST be
 * scoped with `.eq('user_id', userId)`.
 */
export async function resolveCalendarToken(
    token: string | null
): Promise<{ userId: string; db: SupabaseClient } | null> {
    if (!token || token.length < 20 || token.length > 128) return null
    const db = createAdminSupabase()
    const { data } = await db
        .from('rc_calendar_tokens')
        .select('user_id, revoked_at')
        .eq('token_hash', hashCalendarToken(token))
        .maybeSingle()
    if (!data || data.revoked_at) return null
    // Fire-and-forget usage stamp
    void db.from('rc_calendar_tokens').update({ last_used_at: new Date().toISOString() }).eq('user_id', data.user_id)
    return { userId: data.user_id as string, db }
}

/** Cookie-session auth (RLS-enforced client). */
export async function requireSessionUser(): Promise<{ userId: string; db: SupabaseClient } | null> {
    const db = await createServerSupabase()
    const {
        data: { user },
    } = await db.auth.getUser()
    if (!user) return null
    return { userId: user.id, db }
}

/** Verify assignment belongs to the signed-in user before mutating child tables. */
export async function requireOwnedAssignment(
    db: SupabaseClient,
    userId: string,
    assignmentId: string
): Promise<Pick<RcAssignment, 'id' | 'title' | 'topic' | 'description' | 'citation_style' | 'due_at' | 'target_at' | 'status'> | null> {
    const { data } = await db
        .from('rc_assignments')
        .select('id, title, topic, description, citation_style, due_at, target_at, status')
        .eq('id', assignmentId)
        .eq('user_id', userId)
        .maybeSingle()
    return (data as Pick<RcAssignment, 'id' | 'title' | 'topic' | 'description' | 'citation_style' | 'due_at' | 'target_at' | 'status'> | null) ?? null
}

/**
 * Ensure all 10 canonical 4-Stage Outline blocks exist in `rc_outline_sections`
 * (`opening`, `pros_1..4`, `cons_1..4`, `opinion_closing`) so source linking
 * (`cited_in_section_ids`) and section drafting always have stable UUIDs.
 * Gracefully remaps any legacy 4-paragraph labels in place so existing IDs/links are preserved.
 */
const LEGACY_OUTLINE_LABEL_MAP: Record<string, string> = {
    paragraph_1_thesis: 'opening',
    paragraph_2_core_argument: 'pros_1',
    paragraph_3_counterpoint_or_pillar: 'cons_1',
    paragraph_4_conclusion: 'opinion_closing',
}

export async function ensureCanonicalOutlineSections(
    db: SupabaseClient,
    userId: string,
    assignmentId: string
): Promise<{ sections: RcOutlineSection[]; error?: string }> {
    const { data: existing, error } = await db
        .from('rc_outline_sections')
        .select('*')
        .eq('assignment_id', assignmentId)
        .eq('user_id', userId)
        .order('position', { ascending: true })
        .order('created_at', { ascending: true })
    if (error) return { sections: [], error: error.message }

    const byLabel = new Map<string, RcOutlineSection>()
    const rows = (existing ?? []) as RcOutlineSection[]
    for (const row of rows) {
        if (!byLabel.has(row.label)) byLabel.set(row.label, row)
    }

    // Remap legacy 4-paragraph keys in place if their new target key does not exist yet
    for (const [legacyKey, targetKey] of Object.entries(LEGACY_OUTLINE_LABEL_MAP)) {
        const legacyRow = byLabel.get(legacyKey)
        const spec = OUTLINE_BLOCK_SPECS.find((s) => s.key === targetKey)
        if (legacyRow && spec && !byLabel.has(targetKey)) {
            const { data: migrated } = await db
                .from('rc_outline_sections')
                .update({
                    label: spec.key,
                    position: spec.position,
                    guiding_questions: [...spec.prompts],
                })
                .eq('id', legacyRow.id)
                .eq('user_id', userId)
                .select('*')
                .maybeSingle()
            if (migrated) {
                byLabel.delete(legacyKey)
                byLabel.set(targetKey, migrated as RcOutlineSection)
            }
        }
    }

    const missing = OUTLINE_BLOCK_SPECS.filter((spec) => !byLabel.has(spec.key))
    if (missing.length > 0) {
        const { data: inserted, error: insError } = await db
            .from('rc_outline_sections')
            .insert(
                missing.map((spec) => ({
                    user_id: userId,
                    assignment_id: assignmentId,
                    label: spec.key,
                    position: spec.position,
                    guiding_questions: [...spec.prompts],
                    claim: '',
                    student_notes: '',
                }))
            )
            .select('*')
        if (insError) return { sections: [], error: insError.message }
        for (const row of (inserted ?? []) as RcOutlineSection[]) {
            byLabel.set(row.label, row)
        }
    }

    const ordered = OUTLINE_BLOCK_SPECS.map((spec) => byLabel.get(spec.key)).filter(
        (row): row is RcOutlineSection => Boolean(row)
    )
    return { sections: ordered }
}

// -----------------------------------------------------------------------------
// Milestone persistence
// -----------------------------------------------------------------------------
/**
 * (Re)generate incomplete milestones for an assignment. Completed milestones
 * are kept; their phases are skipped in the new plan.
 */
export async function regenerateMilestones(
    db: SupabaseClient,
    userId: string,
    assignment: Pick<RcAssignment, 'id' | 'kind' | 'due_at' | 'buffer_hours'>
): Promise<{ compressed: boolean; error?: string }> {
    const { data: existing } = await db
        .from('rc_milestones')
        .select('id, phase, completed_at')
        .eq('assignment_id', assignment.id)
        .eq('user_id', userId)

    const done = (existing ?? []).filter((m) => m.completed_at)
    const skipPhases = done.map((m) => m.phase as MilestonePhase)

    const plan = buildSchedule({
        kind: assignment.kind as AssignmentKind,
        dueAt: assignment.due_at,
        bufferHours: assignment.buffer_hours,
        skipPhases,
    })

    const { error: delError } = await db
        .from('rc_milestones')
        .delete()
        .eq('assignment_id', assignment.id)
        .eq('user_id', userId)
        .is('completed_at', null)
    if (delError) return { compressed: plan.compressed, error: delError.message }

    if (plan.milestones.length) {
        const { error } = await db.from('rc_milestones').insert(
            plan.milestones.map((m) => ({
                ...m,
                user_id: userId,
                assignment_id: assignment.id,
            }))
        )
        if (error) return { compressed: plan.compressed, error: error.message }
    }
    return { compressed: plan.compressed }
}

// -----------------------------------------------------------------------------
// Timezone helpers
// -----------------------------------------------------------------------------
interface ZonedParts {
    year: number
    month: number
    day: number
    hour: number
    minute: number
    weekday: number // 0 = Sunday
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export function safeTimezone(tz: string | null | undefined): string {
    if (!tz) return 'America/New_York'
    try {
        new Intl.DateTimeFormat('en-US', { timeZone: tz })
        return tz
    } catch {
        return 'America/New_York'
    }
}

function zonedParts(d: Date, tz: string): ZonedParts {
    const fmt = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        weekday: 'short',
        hourCycle: 'h23',
    })
    const p: Record<string, string> = {}
    for (const part of fmt.formatToParts(d)) p[part.type] = part.value
    return {
        year: Number(p.year),
        month: Number(p.month),
        day: Number(p.day),
        hour: Number(p.hour),
        minute: Number(p.minute),
        weekday: WEEKDAYS.indexOf(p.weekday),
    }
}

/** Convert a wall-clock time in `tz` to a UTC Date. */
export function zonedToUtc(year: number, month: number, day: number, hour: number, tz: string): Date {
    const guess = Date.UTC(year, month - 1, day, hour)
    const p = zonedParts(new Date(guess), tz)
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute)
    return new Date(guess - (asUtc - guess))
}

/**
 * Normalize an extracted due date to an ISO datetime. Date-only values become
 * 11:59 PM in the student's timezone (the common default for "due on" dates).
 */
export function normalizeDueDate(value: string, tz: string): string | null {
    const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim())
    if (dateOnly) {
        const d = zonedToUtc(Number(dateOnly[1]), Number(dateOnly[2]), Number(dateOnly[3]), 23, tz)
        return new Date(d.getTime() + 59 * 60_000).toISOString()
    }
    const parsed = new Date(value)
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
}

/** Weekend window: Friday 3pm → Monday 8am local. If inside it, starts now. */
export function weekendWindow(now: Date, tz: string): { start: Date; end: Date } {
    const p = zonedParts(now, tz)
    const insideWeekend =
        (p.weekday === 5 && p.hour >= 15) || p.weekday === 6 || p.weekday === 0 || (p.weekday === 1 && p.hour < 8)

    // Days until upcoming Friday (0 if today is Friday)
    const daysToFriday = (5 - p.weekday + 7) % 7
    const base = new Date(Date.UTC(p.year, p.month - 1, p.day))

    let fridayOffset = daysToFriday
    if (insideWeekend) {
        fridayOffset = p.weekday === 5 ? 0 : p.weekday === 6 ? -1 : p.weekday === 0 ? -2 : -3
    }
    const friday = new Date(base.getTime() + fridayOffset * 86_400_000)
    const monday = new Date(friday.getTime() + 3 * 86_400_000)

    const start = insideWeekend
        ? now
        : zonedToUtc(friday.getUTCFullYear(), friday.getUTCMonth() + 1, friday.getUTCDate(), 15, tz)
    const end = zonedToUtc(monday.getUTCFullYear(), monday.getUTCMonth() + 1, monday.getUTCDate(), 8, tz)
    return { start, end }
}

// -----------------------------------------------------------------------------
// Status computation (shared by /status and the in-app card)
// -----------------------------------------------------------------------------
function hoursUntil(iso: string, now: Date): number {
    return Math.round(((new Date(iso).getTime() - now.getTime()) / 3_600_000) * 10) / 10
}

function speakWhen(iso: string, now: Date, tz: string): string {
    const h = hoursUntil(iso, now)
    if (h < 0) return 'overdue'
    if (h < 1) return 'within the hour'
    if (h < 24) return `in ${Math.round(h)} hour${Math.round(h) === 1 ? '' : 's'}`
    const day = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long' }).format(new Date(iso))
    return h < 24 * 6 ? `on ${day}` : `in ${Math.round(h / 24)} days`
}

export async function computeStatus(db: SupabaseClient, userId: string, now = new Date()): Promise<RcStatusPayload> {
    const { data: profile } = await db.from('rc_profiles').select('timezone').eq('user_id', userId).maybeSingle()
    const tz = safeTimezone(profile?.timezone)

    const horizonMs = now.getTime() + 21 * 86_400_000
    const since = new Date(now.getTime() - 14 * 86_400_000).toISOString()

    const [{ data: assignments }, { data: milestones }] = await Promise.all([
        db
            .from('rc_assignments')
            .select('id, title, kind, due_at, target_at, status')
            .eq('user_id', userId)
            .in('status', ['not_started', 'in_progress'])
            .gte('due_at', since)
            .order('due_at', { ascending: true }),
        db
            .from('rc_milestones')
            .select('id, assignment_id, title, phase, due_at, est_minutes, completed_at, position')
            .eq('user_id', userId)
            .order('due_at', { ascending: true })
            .order('position', { ascending: true }),
    ])

    const active = (assignments ?? []) as Pick<RcAssignment, 'id' | 'title' | 'kind' | 'due_at' | 'target_at' | 'status'>[]
    const activeIds = new Set(active.map((a) => a.id))
    const titleById = new Map(active.map((a) => [a.id, a.title]))
    const ms = ((milestones ?? []) as Pick<
        RcMilestone,
        'id' | 'assignment_id' | 'title' | 'phase' | 'due_at' | 'est_minutes' | 'completed_at' | 'position'
    >[]).filter((m) => activeIds.has(m.assignment_id))

    const toItem = (m: (typeof ms)[number]): RcStatusItem => ({
        type: 'milestone',
        id: m.id,
        assignment_id: m.assignment_id,
        title: m.title,
        assignment_title: titleById.get(m.assignment_id) ?? '',
        due_at: m.due_at,
        hours_until: hoursUntil(m.due_at, now),
    })

    // Sort all incomplete milestones chronologically with phase-position tie-breaker
    const open = ms
        .filter((m) => !m.completed_at)
        .sort((a, b) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime() || a.position - b.position)

    const overdueMs = open.filter((m) => new Date(m.due_at) < now).map(toItem)
    const upcomingMs = open
        .filter((m) => new Date(m.due_at) >= now && new Date(m.due_at).getTime() <= horizonMs)
        .map(toItem)

    const overdueAssignments: RcStatusItem[] = active
        .filter((a) => new Date(a.due_at) < now)
        .map((a) => ({
            type: 'assignment',
            id: a.id,
            assignment_id: a.id,
            title: `${a.title} (hard due)`,
            assignment_title: a.title,
            due_at: a.due_at,
            hours_until: hoursUntil(a.due_at, now),
        }))

    const upcomingDue: RcStatusItem[] = active
        .filter((a) => new Date(a.due_at) >= now && new Date(a.due_at).getTime() - now.getTime() < 7 * 86_400_000)
        .map((a) => ({
            type: 'assignment',
            id: a.id,
            assignment_id: a.id,
            title: `${a.title} (hard due)`,
            assignment_title: a.title,
            due_at: a.due_at,
            hours_until: hoursUntil(a.due_at, now),
        }))

    const upcoming = [...upcomingMs, ...upcomingDue]
        .sort((a, b) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime())
        .slice(0, 8)
    const overdue = [...overdueAssignments, ...overdueMs]

    // Weekend / free-time risk: open work due before the weekend ends that isn't done yet.
    const { start, end } = weekendWindow(now, tz)
    const riskItems = open.filter((m) => new Date(m.due_at) <= end)
    const workMinutes = riskItems.reduce((sum, m) => sum + (m.est_minutes || 0), 0)
    const insideWindowItems = riskItems.filter((m) => new Date(m.due_at) >= start)
    const hardDueInWeekend = active.filter(
        (a) => new Date(a.due_at) >= start && new Date(a.due_at) <= end
    ).length

    let level: WeekendRiskLevel = 'clear'
    if (workMinutes > 0) level = 'light'
    if (workMinutes > 180 || overdueMs.length > 0 || hardDueInWeekend > 0) level = 'moderate'
    if (workMinutes > 420 || overdueMs.length >= 3 || (hardDueInWeekend > 0 && insideWindowItems.length > 0)) level = 'high'

    const hrs = Math.round((workMinutes / 60) * 10) / 10
    const reason =
        level === 'clear'
            ? 'Nothing is scheduled to spill into your weekend. Free time is protected.'
            : `${hrs} hour${hrs === 1 ? '' : 's'} of planned work is due before Monday morning` +
              (overdueMs.length ? `, including ${overdueMs.length} overdue step${overdueMs.length === 1 ? '' : 's'}` : '') +
              (hardDueInWeekend ? `, and ${hardDueInWeekend} hard deadline${hardDueInWeekend === 1 ? '' : 's'} land on the weekend` : '') +
              '. Finish it before Friday afternoon to keep the weekend free.'

    const total = ms.length
    const doneCount = ms.filter((m) => m.completed_at).length
    const percent = total ? Math.round((doneCount / total) * 100) : 0
    // Always point NEXT UP to the earliest incomplete milestone across active assignments
    const nextUp = open.length > 0 ? toItem(open[0]) : upcomingDue[0] ?? overdueAssignments[0] ?? null

    const riskPhrase: Record<WeekendRiskLevel, string> = {
        clear: 'Your weekend looks clear.',
        light: `Weekend risk is light: about ${hrs} hours of work left before Monday.`,
        moderate: `Weekend risk is moderate: about ${hrs} hours of work left before Monday.`,
        high: `Weekend risk is high: about ${hrs} hours of work left before Monday. Get ahead today.`,
    }

    const speechParts: string[] = []
    if (!active.length) {
        speechParts.push('You have no active assignments in Rubric Coach.')
    } else {
        speechParts.push(`You're ${percent} percent through your current milestones.`)
        if (overdue.length) speechParts.push(`${overdue.length} item${overdue.length === 1 ? ' is' : 's are'} overdue.`)
        if (nextUp) speechParts.push(`Next up: ${nextUp.title} for ${nextUp.assignment_title}, ${speakWhen(nextUp.due_at, now, tz)}.`)
    }
    speechParts.push(riskPhrase[level])

    const summary = active.length
        ? `${active.length} active · ${doneCount}/${total} milestones · ${overdue.length} overdue · weekend ${level}`
        : 'No active assignments'

    return {
        generated_at: now.toISOString(),
        summary,
        speech: speechParts.join(' '),
        progress: { active_assignments: active.length, milestones_total: total, milestones_done: doneCount, percent },
        next_up: nextUp,
        upcoming,
        overdue,
        weekend_risk: {
            level,
            window_start: start.toISOString(),
            window_end: end.toISOString(),
            work_minutes_due: workMinutes,
            items_due: riskItems.length,
            reason,
        },
    }
}
