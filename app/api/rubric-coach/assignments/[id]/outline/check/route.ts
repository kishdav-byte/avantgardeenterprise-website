import { NextRequest, NextResponse } from 'next/server'
import { reviewOutline } from '@/lib/rubric-coach-ai'
import {
    ensureCanonicalOutlineSections,
    requireOwnedAssignment,
    requireSessionUser,
} from '@/lib/rubric-coach-server'
import {
    OUTLINE_BLOCK_SPECS,
    RC_DAILY_OUTLINE_CHECK_LIMIT,
    saveOutlineBlocksSchema,
    type RcRubricCriterion,
    type RcSource,
} from '@/lib/rubric-coach-types'

export const dynamic = 'force-dynamic'
export const maxDuration = 45

type Ctx = { params: Promise<{ id: string }> }

/**
 * POST /api/rubric-coach/assignments/[id]/outline/check
 * Reviews structural clarity, thesis alignment, and source mapping across the 4 outline blocks.
 * Strictly non-generative: never writes outline text or draft paragraphs.
 */
export async function POST(req: NextRequest, { params }: Ctx) {
    const auth = await requireSessionUser()
    if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    const { id } = await params
    const { userId, db } = auth

    const assignment = await requireOwnedAssignment(db, userId, id)
    if (!assignment) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    // Rate-limit outline checks
    const dayAgo = new Date(Date.now() - 86_400_000).toISOString()
    const { count } = await db
        .from('rc_usage')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('action', 'outline_check')
        .gte('created_at', dayAgo)
    if ((count ?? 0) >= RC_DAILY_OUTLINE_CHECK_LIMIT) {
        return NextResponse.json(
            { error: `Daily outline check limit (${RC_DAILY_OUTLINE_CHECK_LIMIT}) reached.` },
            { status: 429 }
        )
    }

    // Flush any pending client edits sent with the request so DB stays in sync
    const rawBody = await req.json().catch(() => null)
    const ensured = await ensureCanonicalOutlineSections(db, userId, id)
    if (ensured.error) return NextResponse.json({ error: ensured.error }, { status: 500 })

    const byKey = new Map(ensured.sections.map((s) => [s.label, s]))
    if (rawBody && typeof rawBody === 'object' && 'blocks' in rawBody) {
        const parsed = saveOutlineBlocksSchema.safeParse(rawBody)
        if (parsed.success) {
            for (const b of parsed.data.blocks) {
                const existing = byKey.get(b.key)
                if (!existing) continue
                const { data: updated } = await db
                    .from('rc_outline_sections')
                    .update({
                        claim: b.claim ?? existing.claim ?? '',
                        student_notes: b.student_notes ?? existing.student_notes ?? '',
                    })
                    .eq('id', existing.id)
                    .eq('assignment_id', id)
                    .eq('user_id', userId)
                    .select('*')
                    .maybeSingle()
                if (updated) byKey.set(b.key, updated)
            }
        }
    }

    const totalText = Array.from(byKey.values())
        .map((s) => `${s.claim ?? ''} ${s.student_notes ?? ''}`.trim())
        .join('')
    if (totalText.length < 10) {
        return NextResponse.json(
            { error: 'Write at least your working thesis or one outline claim first—Rubric Coach reviews your thinking rather than generating an outline for you.' },
            { status: 400 }
        )
    }

    const [{ data: sourcesData }, { data: criteriaData }] = await Promise.all([
        db
            .from('rc_sources')
            .select('*')
            .eq('assignment_id', id)
            .eq('user_id', userId)
            .order('created_at', { ascending: true }),
        db
            .from('rc_rubric_criteria')
            .select('name, plain_language, weight_pct, points')
            .eq('assignment_id', id)
            .eq('user_id', userId)
            .order('position', { ascending: true }),
    ])

    const sources = (sourcesData ?? []) as RcSource[]
    const criteria = (criteriaData ?? []) as Pick<RcRubricCriterion, 'name' | 'plain_language' | 'weight_pct' | 'points'>[]

    await db.from('rc_usage').insert({ user_id: userId, action: 'outline_check' })

    const blocks = OUTLINE_BLOCK_SPECS.map((spec) => {
        const sec = byKey.get(spec.key)
        const secId = sec?.id ?? ''
        const linked = sources
            .filter((src) => Array.isArray(src.cited_in_section_ids) && src.cited_in_section_ids.includes(secId))
            .map((src) => src.id)
        return {
            key: spec.key,
            title: spec.title,
            claim: sec?.claim ?? '',
            student_notes: sec?.student_notes ?? '',
            linked_source_ids: linked,
        }
    })

    const result = await reviewOutline({
        assignment: {
            title: assignment.title,
            topic: assignment.topic,
            description: assignment.description,
            citation_style: assignment.citation_style,
        },
        criteria,
        sources: sources.map((s) => ({ id: s.id, title: s.title, author: s.author, notes: s.notes })),
        blocks,
    })

    return NextResponse.json(result)
}
