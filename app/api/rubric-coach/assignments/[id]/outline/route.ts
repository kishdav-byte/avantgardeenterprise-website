import { NextRequest, NextResponse } from 'next/server'
import {
    ensureCanonicalOutlineSections,
    requireOwnedAssignment,
    requireSessionUser,
} from '@/lib/rubric-coach-server'
import { getOutlineBlockSpec, saveOutlineBlocksSchema } from '@/lib/rubric-coach-types'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/**
 * GET /api/rubric-coach/assignments/[id]/outline
 * Loads (and seeds if missing) the 4 guided outline blocks plus logged sources and draft sections.
 */
export async function GET(_req: NextRequest, { params }: Ctx) {
    const auth = await requireSessionUser()
    if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    const { id } = await params

    const assignment = await requireOwnedAssignment(auth.db, auth.userId, id)
    if (!assignment) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const [outlineRes, sourcesRes, draftsRes, auditRes] = await Promise.all([
        ensureCanonicalOutlineSections(auth.db, auth.userId, id),
        auth.db
            .from('rc_sources')
            .select('*')
            .eq('assignment_id', id)
            .eq('user_id', auth.userId)
            .order('created_at', { ascending: true }),
        auth.db
            .from('rc_draft_sections')
            .select('*')
            .eq('assignment_id', id)
            .eq('user_id', auth.userId)
            .order('position', { ascending: true }),
        auth.db
            .from('rc_draft_audits')
            .select('*')
            .eq('assignment_id', id)
            .eq('user_id', auth.userId)
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle(),
    ])

    if (outlineRes.error) return NextResponse.json({ error: outlineRes.error }, { status: 500 })
    if (sourcesRes.error) return NextResponse.json({ error: sourcesRes.error.message }, { status: 500 })
    if (draftsRes.error) return NextResponse.json({ error: draftsRes.error.message }, { status: 500 })

    return NextResponse.json({
        sections: outlineRes.sections,
        sources: sourcesRes.data ?? [],
        drafts: draftsRes.data ?? [],
        latest_audit: auditRes.data ?? null,
    })
}

/**
 * PATCH /api/rubric-coach/assignments/[id]/outline
 * Debounced persistence for one or more of the 4 structured outline blocks.
 */
export async function PATCH(req: NextRequest, { params }: Ctx) {
    const auth = await requireSessionUser()
    if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    const { id } = await params

    const assignment = await requireOwnedAssignment(auth.db, auth.userId, id)
    if (!assignment) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const parsed = saveOutlineBlocksSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
        return NextResponse.json({ error: 'Invalid outline blocks', details: parsed.error.issues }, { status: 400 })
    }

    const ensured = await ensureCanonicalOutlineSections(auth.db, auth.userId, id)
    if (ensured.error) return NextResponse.json({ error: ensured.error }, { status: 500 })

    const byKey = new Map(ensured.sections.map((s) => [s.label, s]))
    for (const block of parsed.data.blocks) {
        const existing = byKey.get(block.key)
        const spec = getOutlineBlockSpec(block.key)
        if (!existing || !spec) continue

        const patch: Record<string, unknown> = {
            position: spec.position,
            guiding_questions: [...spec.prompts],
        }
        if (block.claim !== undefined) patch.claim = block.claim ?? ''
        if (block.student_notes !== undefined) patch.student_notes = block.student_notes ?? ''

        const { data: updated, error } = await auth.db
            .from('rc_outline_sections')
            .update(patch)
            .eq('id', existing.id)
            .eq('assignment_id', id)
            .eq('user_id', auth.userId)
            .select('*')
            .single()

        if (error) return NextResponse.json({ error: error.message }, { status: 500 })
        byKey.set(block.key, updated)
    }

    if (assignment.status === 'not_started') {
        await auth.db
            .from('rc_assignments')
            .update({ status: 'in_progress' })
            .eq('id', id)
            .eq('user_id', auth.userId)
    }

    return NextResponse.json({
        ok: true,
        sections: Array.from(byKey.values()).sort((a, b) => a.position - b.position),
    })
}
