import { NextRequest, NextResponse } from 'next/server'
import { requireOwnedAssignment, requireSessionUser } from '@/lib/rubric-coach-server'
import { createSourceSchema } from '@/lib/rubric-coach-types'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/** GET /api/rubric-coach/assignments/[id]/sources — list logged sources for an assignment */
export async function GET(_req: NextRequest, { params }: Ctx) {
    const auth = await requireSessionUser()
    if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    const { id } = await params

    const assignment = await requireOwnedAssignment(auth.db, auth.userId, id)
    if (!assignment) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const { data, error } = await auth.db
        .from('rc_sources')
        .select('*')
        .eq('assignment_id', id)
        .eq('user_id', auth.userId)
        .order('created_at', { ascending: true })

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ sources: data ?? [] })
}

/** POST /api/rubric-coach/assignments/[id]/sources — log a key source into rc_sources */
export async function POST(req: NextRequest, { params }: Ctx) {
    const auth = await requireSessionUser()
    if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    const { id } = await params

    const assignment = await requireOwnedAssignment(auth.db, auth.userId, id)
    if (!assignment) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const parsed = createSourceSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
        return NextResponse.json({ error: 'Invalid source entry', details: parsed.error.issues }, { status: 400 })
    }

    const { data, error } = await auth.db
        .from('rc_sources')
        .insert({
            user_id: auth.userId,
            assignment_id: id,
            ...parsed.data,
        })
        .select('*')
        .single()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    if (assignment.status === 'not_started') {
        await auth.db
            .from('rc_assignments')
            .update({ status: 'in_progress' })
            .eq('id', id)
            .eq('user_id', auth.userId)
    }

    return NextResponse.json({ source: data })
}
