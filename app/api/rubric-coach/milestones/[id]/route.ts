import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireSessionUser } from '@/lib/rubric-coach-server'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

const patchSchema = z
    .object({
        completed: z.boolean(),
        due_at: z.string().datetime({ offset: true }),
        title: z.string().min(1).max(200),
        est_minutes: z.number().int().min(5).max(1440),
    })
    .partial()

/** PATCH /api/rubric-coach/milestones/[id] — toggle completion or reschedule a single milestone. */
export async function PATCH(req: NextRequest, { params }: Ctx) {
    const auth = await requireSessionUser()
    if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    const { id } = await params

    const parsed = patchSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Invalid update' }, { status: 400 })

    const { completed, ...rest } = parsed.data
    const update: Record<string, unknown> = { ...rest }
    if (completed !== undefined) update.completed_at = completed ? new Date().toISOString() : null

    const { data, error } = await auth.db
        .from('rc_milestones')
        .update(update)
        .eq('id', id)
        .eq('user_id', auth.userId)
        .select('*, rc_assignments(id, status)')
        .maybeSingle()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    // First completed milestone moves the assignment to in_progress.
    if (completed && data.rc_assignments?.status === 'not_started') {
        await auth.db
            .from('rc_assignments')
            .update({ status: 'in_progress' })
            .eq('id', data.assignment_id)
            .eq('user_id', auth.userId)
    }
    return NextResponse.json({ milestone: data })
}
