import { NextRequest, NextResponse } from 'next/server'
import { requireSessionUser, regenerateMilestones } from '@/lib/rubric-coach-server'
import { computeTargetAt, defaultBufferFor } from '@/lib/rubric-coach-schedule'
import { saveAssignmentsSchema } from '@/lib/rubric-coach-types'

export const dynamic = 'force-dynamic'

const SELECT = '*, rc_courses(id, name), rc_milestones(*), rc_rubric_criteria(*)'

/** GET /api/rubric-coach/assignments — all assignments with milestones + criteria */
export async function GET() {
    const auth = await requireSessionUser()
    if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })

    const [{ data, error }, { data: courses }] = await Promise.all([
        auth.db
            .from('rc_assignments')
            .select(SELECT)
            .eq('user_id', auth.userId)
            .order('due_at', { ascending: true })
            .order('position', { referencedTable: 'rc_milestones', ascending: true })
            .order('position', { referencedTable: 'rc_rubric_criteria', ascending: true }),
        auth.db.from('rc_courses').select('*').eq('user_id', auth.userId).order('created_at', { ascending: false }),
    ])

    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ assignments: data ?? [], courses: courses ?? [] })
}

/** POST /api/rubric-coach/assignments — bulk save confirmed items and auto-generate milestones */
export async function POST(req: NextRequest) {
    const auth = await requireSessionUser()
    if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    const { userId, db } = auth

    const parsed = saveAssignmentsSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) {
        return NextResponse.json({ error: 'Invalid assignments', details: parsed.error.issues }, { status: 400 })
    }
    const { course, items, intake_source } = parsed.data

    // Resolve or create course
    let courseId: string | null = null
    if (course?.id) {
        const { data } = await db.from('rc_courses').select('id').eq('id', course.id).eq('user_id', userId).maybeSingle()
        courseId = data?.id ?? null
    } else if (course?.name) {
        const { data, error } = await db
            .from('rc_courses')
            .insert({
                user_id: userId,
                name: course.name,
                term: course.term ?? null,
                instructor: course.instructor ?? null,
                level: course.level ?? 'college',
            })
            .select('id')
            .single()
        if (error) return NextResponse.json({ error: error.message }, { status: 500 })
        courseId = data.id
    }

    const rows = items.map((item) => {
        const buffer = item.buffer_hours ?? defaultBufferFor(item.kind)
        return {
            user_id: userId,
            course_id: courseId,
            title: item.title,
            kind: item.kind,
            description: item.description ?? null,
            due_at: item.due_at,
            points: item.points ?? null,
            weight_pct: item.weight_pct ?? null,
            citation_style: item.citation_style ?? null,
            buffer_hours: buffer,
            target_at: computeTargetAt(new Date(item.due_at), buffer).toISOString(),
            intake_source,
        }
    })

    const { data: inserted, error } = await db
        .from('rc_assignments')
        .insert(rows)
        .select('id, kind, due_at, buffer_hours')
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    const compressed: string[] = []
    for (const a of inserted ?? []) {
        const res = await regenerateMilestones(db, userId, a)
        if (res.error) return NextResponse.json({ error: res.error }, { status: 500 })
        if (res.compressed) compressed.push(a.id)
    }

    return NextResponse.json({ created: inserted?.length ?? 0, ids: inserted?.map((a) => a.id) ?? [], compressed })
}
