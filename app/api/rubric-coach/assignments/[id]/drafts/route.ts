import { NextRequest, NextResponse } from 'next/server'
import { requireOwnedAssignment, requireSessionUser } from '@/lib/rubric-coach-server'
import {
    carryToDraftSchema,
    getOutlineBlockSpec,
    updateDraftSectionSchema,
    type RcDraftSection,
    type RcOutlineSection,
} from '@/lib/rubric-coach-types'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

function countWords(text: string): number {
    const trimmed = text.trim()
    return trimmed ? trimmed.split(/\s+/).length : 0
}

/**
 * POST /api/rubric-coach/assignments/[id]/drafts
 * Ensures `rc_draft_sections` rows exist for one or more `rc_outline_sections` IDs
 * without auto-generating any draft prose.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
    const auth = await requireSessionUser()
    if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    const { id } = await params

    const assignment = await requireOwnedAssignment(auth.db, auth.userId, id)
    if (!assignment) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const parsed = carryToDraftSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
        return NextResponse.json({ error: 'Invalid carry payload', details: parsed.error.issues }, { status: 400 })
    }

    const requestedIds = Array.from(new Set(parsed.data.outline_section_ids))

    const [{ data: outlineRows, error: outErr }, { data: existingDrafts, error: draftErr }] = await Promise.all([
        auth.db
            .from('rc_outline_sections')
            .select('*')
            .eq('assignment_id', id)
            .eq('user_id', auth.userId)
            .in('id', requestedIds),
        auth.db
            .from('rc_draft_sections')
            .select('*')
            .eq('assignment_id', id)
            .eq('user_id', auth.userId)
            .order('position', { ascending: true }),
    ])
    if (outErr) return NextResponse.json({ error: outErr.message }, { status: 500 })
    if (draftErr) return NextResponse.json({ error: draftErr.message }, { status: 500 })

    const byOutlineId = new Map<string, RcDraftSection>()
    for (const d of (existingDrafts ?? []) as RcDraftSection[]) {
        if (d.outline_section_id) byOutlineId.set(d.outline_section_id, d)
    }

    const carriedIds: string[] = []
    const toInsert: {
        user_id: string
        assignment_id: string
        outline_section_id: string
        label: string
        position: number
        content: string
        word_count: number
    }[] = []

    for (const sec of (outlineRows ?? []) as RcOutlineSection[]) {
        const existing = byOutlineId.get(sec.id)
        if (existing) {
            carriedIds.push(existing.id)
            continue
        }
        const spec = getOutlineBlockSpec(sec.label)
        toInsert.push({
            user_id: auth.userId,
            assignment_id: id,
            outline_section_id: sec.id,
            label: spec?.title ?? sec.label,
            position: spec?.position ?? sec.position,
            content: '',
            word_count: 0,
        })
    }

    if (toInsert.length > 0) {
        const { data: inserted, error: insErr } = await auth.db
            .from('rc_draft_sections')
            .insert(toInsert)
            .select('*')
        if (insErr) return NextResponse.json({ error: insErr.message }, { status: 500 })
        for (const row of (inserted ?? []) as RcDraftSection[]) {
            carriedIds.push(row.id)
        }
    }

    const { data: allDrafts, error: allErr } = await auth.db
        .from('rc_draft_sections')
        .select('*')
        .eq('assignment_id', id)
        .eq('user_id', auth.userId)
        .order('position', { ascending: true })
    if (allErr) return NextResponse.json({ error: allErr.message }, { status: 500 })

    return NextResponse.json({
        carried_ids: carriedIds,
        drafts: allDrafts ?? [],
    })
}

/**
 * PATCH /api/rubric-coach/assignments/[id]/drafts
 * Debounced save for a student's section draft content (+ optional version snapshot).
 * Supports updating by `id` OR upserting directly by `outline_section_id`.
 */
export async function PATCH(req: NextRequest, { params }: Ctx) {
    const auth = await requireSessionUser()
    if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    const { id } = await params

    const assignment = await requireOwnedAssignment(auth.db, auth.userId, id)
    if (!assignment) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const parsed = updateDraftSectionSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
        return NextResponse.json({ error: 'Invalid draft update', details: parsed.error.issues }, { status: 400 })
    }

    const word_count = countWords(parsed.data.content)
    let draft: RcDraftSection | null = null

    if (parsed.data.id) {
        const { data, error } = await auth.db
            .from('rc_draft_sections')
            .update({ content: parsed.data.content, word_count })
            .eq('id', parsed.data.id)
            .eq('assignment_id', id)
            .eq('user_id', auth.userId)
            .select('*')
            .maybeSingle()
        if (error) return NextResponse.json({ error: error.message }, { status: 500 })
        draft = (data as RcDraftSection | null) ?? null
    } else if (parsed.data.outline_section_id) {
        const { data: existing } = await auth.db
            .from('rc_draft_sections')
            .select('*')
            .eq('assignment_id', id)
            .eq('user_id', auth.userId)
            .eq('outline_section_id', parsed.data.outline_section_id)
            .order('created_at', { ascending: true })
            .limit(1)
            .maybeSingle()

        if (existing) {
            const { data, error } = await auth.db
                .from('rc_draft_sections')
                .update({ content: parsed.data.content, word_count })
                .eq('id', existing.id)
                .eq('assignment_id', id)
                .eq('user_id', auth.userId)
                .select('*')
                .single()
            if (error) return NextResponse.json({ error: error.message }, { status: 500 })
            draft = data as RcDraftSection
        } else {
            const { data: outlineSec } = await auth.db
                .from('rc_outline_sections')
                .select('*')
                .eq('id', parsed.data.outline_section_id)
                .eq('assignment_id', id)
                .eq('user_id', auth.userId)
                .maybeSingle()
            if (!outlineSec) return NextResponse.json({ error: 'Outline block not found' }, { status: 404 })
            const spec = getOutlineBlockSpec((outlineSec as RcOutlineSection).label)
            const { data, error } = await auth.db
                .from('rc_draft_sections')
                .insert({
                    user_id: auth.userId,
                    assignment_id: id,
                    outline_section_id: outlineSec.id,
                    label: spec?.title ?? (outlineSec as RcOutlineSection).label,
                    position: spec?.position ?? (outlineSec as RcOutlineSection).position,
                    content: parsed.data.content,
                    word_count,
                })
                .select('*')
                .single()
            if (error) return NextResponse.json({ error: error.message }, { status: 500 })
            draft = data as RcDraftSection
        }
    }

    if (!draft) return NextResponse.json({ error: 'Draft section not found' }, { status: 404 })

    if (parsed.data.snapshot && parsed.data.content.trim().length > 0) {
        await auth.db.from('rc_draft_section_versions').insert({
            user_id: auth.userId,
            draft_section_id: draft.id,
            content: parsed.data.content,
        })
    }

    if (word_count > 0 && assignment.status === 'not_started') {
        await auth.db
            .from('rc_assignments')
            .update({ status: 'in_progress' })
            .eq('id', id)
            .eq('user_id', auth.userId)
    }

    return NextResponse.json({ draft })
}
