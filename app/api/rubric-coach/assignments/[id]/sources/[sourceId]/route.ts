import { NextRequest, NextResponse } from 'next/server'
import { requireOwnedAssignment, requireSessionUser } from '@/lib/rubric-coach-server'
import { updateSourceSchema } from '@/lib/rubric-coach-types'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string; sourceId: string }> }

/** PATCH /api/rubric-coach/assignments/[id]/sources/[sourceId] — update source fields or outline section links */
export async function PATCH(req: NextRequest, { params }: Ctx) {
    const auth = await requireSessionUser()
    if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    const { id, sourceId } = await params

    const assignment = await requireOwnedAssignment(auth.db, auth.userId, id)
    if (!assignment) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const parsed = updateSourceSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
        return NextResponse.json({ error: 'Invalid source update', details: parsed.error.issues }, { status: 400 })
    }

    // If cited_in_section_ids is provided, ensure every section ID belongs to this assignment & user.
    const updatePayload: Record<string, unknown> = { ...parsed.data }
    if (parsed.data.cited_in_section_ids !== undefined) {
        const uniqueIds = Array.from(new Set(parsed.data.cited_in_section_ids))
        if (uniqueIds.length > 0) {
            const [{ data: outlineRows }, { data: draftRows }] = await Promise.all([
                auth.db
                    .from('rc_outline_sections')
                    .select('id')
                    .eq('assignment_id', id)
                    .eq('user_id', auth.userId)
                    .in('id', uniqueIds),
                auth.db
                    .from('rc_draft_sections')
                    .select('id')
                    .eq('assignment_id', id)
                    .eq('user_id', auth.userId)
                    .in('id', uniqueIds),
            ])
            const validIds = new Set([
                ...(outlineRows ?? []).map((r) => r.id as string),
                ...(draftRows ?? []).map((r) => r.id as string),
            ])
            updatePayload.cited_in_section_ids = uniqueIds.filter((secId) => validIds.has(secId))
        } else {
            updatePayload.cited_in_section_ids = []
        }
    }

    const { data, error } = await auth.db
        .from('rc_sources')
        .update(updatePayload)
        .eq('id', sourceId)
        .eq('assignment_id', id)
        .eq('user_id', auth.userId)
        .select('*')
        .maybeSingle()

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    if (!data) return NextResponse.json({ error: 'Source not found' }, { status: 404 })
    return NextResponse.json({ source: data })
}

/** DELETE /api/rubric-coach/assignments/[id]/sources/[sourceId] — delete a logged source */
export async function DELETE(_req: NextRequest, { params }: Ctx) {
    const auth = await requireSessionUser()
    if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    const { id, sourceId } = await params

    const { error } = await auth.db
        .from('rc_sources')
        .delete()
        .eq('id', sourceId)
        .eq('assignment_id', id)
        .eq('user_id', auth.userId)

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
}
