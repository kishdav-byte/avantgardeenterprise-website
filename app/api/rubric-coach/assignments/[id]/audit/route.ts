import { NextRequest, NextResponse } from 'next/server'
import { runRubricAudit } from '@/lib/rubric-coach-ai'
import {
    ensureCanonicalOutlineSections,
    requireOwnedAssignment,
    requireSessionUser,
} from '@/lib/rubric-coach-server'
import {
    OUTLINE_BLOCK_SPECS,
    RC_DAILY_AUDIT_LIMIT,
    type RcDraftSection,
    type RcRubricCriterion,
    type RcSource,
} from '@/lib/rubric-coach-types'

export const dynamic = 'force-dynamic'
export const maxDuration = 45

type Ctx = { params: Promise<{ id: string }> }

/**
 * POST /api/rubric-coach/assignments/[id]/audit
 * Advisory rubric & 4-stage structure alignment check.
 * Persists results in `rc_draft_audits` and NEVER generates essay text or outlines.
 */
export async function POST(_req: NextRequest, { params }: Ctx) {
    const auth = await requireSessionUser()
    if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    const { id } = await params
    const { userId, db } = auth

    const assignment = await requireOwnedAssignment(db, userId, id)
    if (!assignment) return NextResponse.json({ error: 'Not found' }, { status: 404 })

    const dayAgo = new Date(Date.now() - 86_400_000).toISOString()
    const { count } = await db
        .from('rc_usage')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('action', 'rubric_audit')
        .gte('created_at', dayAgo)
    if ((count ?? 0) >= RC_DAILY_AUDIT_LIMIT) {
        return NextResponse.json(
            { error: `Daily rubric audit limit (${RC_DAILY_AUDIT_LIMIT}) reached.` },
            { status: 429 }
        )
    }

    const [ensured, { data: draftsData }, { data: sourcesData }, { data: criteriaData }] = await Promise.all([
        ensureCanonicalOutlineSections(db, userId, id),
        db
            .from('rc_draft_sections')
            .select('*')
            .eq('assignment_id', id)
            .eq('user_id', userId)
            .order('position', { ascending: true }),
        db
            .from('rc_sources')
            .select('*')
            .eq('assignment_id', id)
            .eq('user_id', userId)
            .order('created_at', { ascending: true }),
        db
            .from('rc_rubric_criteria')
            .select('name, plain_language, weight_pct, points, levels')
            .eq('assignment_id', id)
            .eq('user_id', userId)
            .order('position', { ascending: true }),
    ])

    if (ensured.error) return NextResponse.json({ error: ensured.error }, { status: 500 })

    const outlineByKey = new Map(ensured.sections.map((s) => [s.label, s]))
    const drafts = (draftsData ?? []) as RcDraftSection[]
    const draftByOutlineId = new Map<string, RcDraftSection>()
    for (const d of drafts) {
        if (d.outline_section_id) draftByOutlineId.set(d.outline_section_id, d)
    }
    const sources = (sourcesData ?? []) as RcSource[]
    const criteria = (criteriaData ?? []) as Pick<
        RcRubricCriterion,
        'name' | 'plain_language' | 'weight_pct' | 'points' | 'levels'
    >[]

    const sections = OUTLINE_BLOCK_SPECS.map((spec) => {
        const outSec = outlineByKey.get(spec.key)
        const draftSec = outSec ? draftByOutlineId.get(outSec.id) : undefined
        const linked = sources
            .filter((src) => {
                const cited = src.cited_in_section_ids ?? []
                return (
                    (outSec ? cited.includes(outSec.id) : false) ||
                    (draftSec ? cited.includes(draftSec.id) : false)
                )
            })
            .map((src) => src.id)

        const content = draftSec?.content ?? ''
        const word_count = content.trim() ? content.trim().split(/\s+/).length : 0

        return {
            key: spec.key,
            stage: spec.stage,
            title: spec.title,
            claim: outSec?.claim ?? '',
            student_notes: outSec?.student_notes ?? '',
            draft_content: content,
            word_count,
            linked_source_ids: linked,
        }
    })

    const hasAnyStudentWork = sections.some(
        (s) => s.claim.trim().length > 0 || s.student_notes.trim().length > 0 || s.word_count > 0
    )
    if (!hasAnyStudentWork) {
        return NextResponse.json(
            {
                error: 'Add outline claims or section draft text first—Rubric Audit evaluates your own work without generating outlines or prose.',
            },
            { status: 400 }
        )
    }

    await db.from('rc_usage').insert({ user_id: userId, action: 'rubric_audit' })

    const { audit, provider } = await runRubricAudit({
        assignment: {
            title: assignment.title,
            topic: assignment.topic,
            description: assignment.description,
            citation_style: assignment.citation_style,
        },
        criteria,
        sources: sources.map((s) => ({ id: s.id, title: s.title, author: s.author, notes: s.notes })),
        sections,
    })

    const resultsPayload = { ...audit, provider }
    const { data: savedAudit, error: saveErr } = await db
        .from('rc_draft_audits')
        .insert({
            user_id: userId,
            assignment_id: id,
            results: resultsPayload,
        })
        .select('*')
        .single()

    if (saveErr) {
        // Still return the audit even if table insert encounters an issue
        return NextResponse.json({
            audit_record: {
                id: 'ephemeral',
                user_id: userId,
                assignment_id: id,
                results: resultsPayload,
                created_at: new Date().toISOString(),
            },
        })
    }

    return NextResponse.json({ audit_record: savedAudit })
}
