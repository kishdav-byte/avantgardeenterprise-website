import { NextRequest, NextResponse } from 'next/server'
import { requireSessionUser, regenerateMilestones } from '@/lib/rubric-coach-server'
import { computeTargetAt } from '@/lib/rubric-coach-schedule'
import { updateAssignmentSchema, type AssignmentKind } from '@/lib/rubric-coach-types'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

const SELECT = '*, rc_courses(id, name), rc_milestones(*), rc_rubric_criteria(*)'

export async function GET(_req: NextRequest, { params }: Ctx) {
    const auth = await requireSessionUser()
    if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    const { id } = await params

    const { data, error } = await auth.db
        .from('rc_assignments')
        .select(SELECT)
        .eq('id', id)
        .eq('user_id', auth.userId)
        .order('position', { referencedTable: 'rc_milestones', ascending: true })
        .order('position', { referencedTable: 'rc_rubric_criteria', ascending: true })
        .maybeSingle()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    if (!data) return NextResponse.json({ error: 'Not found' }, { status: 404 })
    return NextResponse.json({ assignment: data })
}

/** PATCH — update fields; changing due_at / buffer_hours / kind regenerates incomplete milestones. */
export async function PATCH(req: NextRequest, { params }: Ctx) {
    const auth = await requireSessionUser()
    if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    const { id } = await params

    const parsed = updateAssignmentSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Invalid update', details: parsed.error.issues }, { status: 400 })

    const { data: current } = await auth.db
        .from('rc_assignments')
        .select('id, kind, due_at, buffer_hours')
        .eq('id', id)
        .eq('user_id', auth.userId)
        .maybeSingle()
    if (!current) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const update: Record<string, unknown> = { ...parsed.data }
    const reschedule =
        parsed.data.due_at !== undefined || parsed.data.buffer_hours !== undefined || parsed.data.kind !== undefined

    const next = {
        id,
        kind: (parsed.data.kind ?? current.kind) as AssignmentKind,
        due_at: parsed.data.due_at ?? current.due_at,
        buffer_hours: parsed.data.buffer_hours ?? current.buffer_hours,
    }
    if (reschedule) update.target_at = computeTargetAt(new Date(next.due_at), next.buffer_hours).toISOString()

    const { error } = await auth.db.from('rc_assignments').update(update).eq('id', id).eq('user_id', auth.userId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    let compressed = false
    if (reschedule) {
        const res = await regenerateMilestones(auth.db, auth.userId, next)
        if (res.error) return NextResponse.json({ error: res.error }, { status: 500 })
        compressed = res.compressed
    }
    return NextResponse.json({ ok: true, rescheduled: reschedule, compressed })
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
    const auth = await requireSessionUser()
    if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    const { id } = await params
    const { error } = await auth.db.from('rc_assignments').delete().eq('id', id).eq('user_id', auth.userId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
}
