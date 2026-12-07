import { NextRequest, NextResponse } from 'next/server'
import { requireSessionUser } from '@/lib/rubric-coach-server'
import { saveRubricSchema } from '@/lib/rubric-coach-types'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/** PUT /api/rubric-coach/assignments/[id]/rubric — replace criteria (+ optional topic / citation style). */
export async function PUT(req: NextRequest, { params }: Ctx) {
    const auth = await requireSessionUser()
    if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    const { id } = await params

    const parsed = saveRubricSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Invalid rubric', details: parsed.error.issues }, { status: 400 })

    const { data: assignment } = await auth.db
        .from('rc_assignments')
        .select('id')
        .eq('id', id)
        .eq('user_id', auth.userId)
        .maybeSingle()
    if (!assignment) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const { error: delError } = await auth.db
        .from('rc_rubric_criteria')
        .delete()
        .eq('assignment_id', id)
        .eq('user_id', auth.userId)
    if (delError) return NextResponse.json({ error: delError.message }, { status: 500 })

    if (parsed.data.criteria.length) {
        const { error } = await auth.db.from('rc_rubric_criteria').insert(
            parsed.data.criteria.map((c, i) => ({
                user_id: auth.userId,
                assignment_id: id,
                name: c.name,
                weight_pct: c.weight_pct ?? null,
                points: c.points ?? null,
                plain_language: c.plain_language ?? null,
                levels: c.levels ?? [],
                position: i,
            }))
        )
        if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    }

    const meta: Record<string, unknown> = {}
    if (parsed.data.topic !== undefined) meta.topic = parsed.data.topic
    if (parsed.data.citation_style !== undefined) meta.citation_style = parsed.data.citation_style
    if (Object.keys(meta).length) {
        await auth.db.from('rc_assignments').update(meta).eq('id', id).eq('user_id', auth.userId)
    }

    return NextResponse.json({ ok: true, count: parsed.data.criteria.length })
}
