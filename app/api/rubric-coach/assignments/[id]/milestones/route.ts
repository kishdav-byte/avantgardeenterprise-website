import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireOwnedAssignment, requireSessionUser } from '@/lib/rubric-coach-server'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

const PHASE_KEYS = ['research', 'outline', 'drafting', 'self_audit'] as const
type SupportedPhase = (typeof PHASE_KEYS)[number]

const phaseToggleSchema = z.object({
    phase: z.enum(PHASE_KEYS),
    completed: z.boolean(),
})

const DEFAULT_PHASE_META: Record<SupportedPhase, { title: string; est_minutes: number; position: number }> = {
    research: { title: 'Research & log sources', est_minutes: 180, position: 1 },
    outline: { title: 'Build guided outline', est_minutes: 120, position: 2 },
    drafting: { title: 'Draft all sections', est_minutes: 300, position: 3 },
    self_audit: { title: 'Rubric self-audit & revise (target done)', est_minutes: 90, position: 4 },
}

/**
 * POST /api/rubric-coach/assignments/[id]/milestones
 * Marks or unmarks an assignment phase milestone (`research`, `outline`, `drafting`, `self_audit`).
 */
export async function POST(req: NextRequest, { params }: Ctx) {
    const auth = await requireSessionUser()
    if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    const { id } = await params

    const assignment = await requireOwnedAssignment(auth.db, auth.userId, id)
    if (!assignment) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const parsed = phaseToggleSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Invalid phase update' }, { status: 400 })

    const { phase, completed } = parsed.data
    const completed_at = completed ? new Date().toISOString() : null

    const { data: existing } = await auth.db
        .from('rc_milestones')
        .select('*')
        .eq('assignment_id', id)
        .eq('user_id', auth.userId)
        .eq('phase', phase)
        .order('position', { ascending: true })
        .limit(1)
        .maybeSingle()

    let milestone = existing
    if (existing) {
        const { data, error } = await auth.db
            .from('rc_milestones')
            .update({ completed_at })
            .eq('id', existing.id)
            .eq('user_id', auth.userId)
            .select('*')
            .single()
        if (error) return NextResponse.json({ error: error.message }, { status: 500 })
        milestone = data
    } else {
        const meta = DEFAULT_PHASE_META[phase]
        const { data, error } = await auth.db
            .from('rc_milestones')
            .insert({
                user_id: auth.userId,
                assignment_id: id,
                phase,
                title: meta.title,
                due_at: assignment.target_at || assignment.due_at,
                est_minutes: meta.est_minutes,
                completed_at,
                position: meta.position,
            })
            .select('*')
            .single()
        if (error) return NextResponse.json({ error: error.message }, { status: 500 })
        milestone = data
    }

    if (completed && assignment.status === 'not_started') {
        await auth.db
            .from('rc_assignments')
            .update({ status: 'in_progress' })
            .eq('id', id)
            .eq('user_id', auth.userId)
    }

    return NextResponse.json({ milestone })
}
