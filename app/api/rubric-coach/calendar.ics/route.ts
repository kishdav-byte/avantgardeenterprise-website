import { NextRequest, NextResponse } from 'next/server'
import { resolveCalendarToken } from '@/lib/rubric-coach-server'
import { buildIcsCalendar, type IcsEvent } from '@/lib/rubric-coach-ics'

export const dynamic = 'force-dynamic'

/**
 * GET /api/rubric-coach/calendar.ics?token=...
 * Live subscription feed. Calendar apps can't send cookies, so auth is the
 * per-user revocable token; every query is scoped to the token's user_id.
 */
export async function GET(req: NextRequest) {
    const resolved = await resolveCalendarToken(req.nextUrl.searchParams.get('token'))
    if (!resolved) return new NextResponse('Invalid or revoked calendar token', { status: 401 })
    const { userId, db } = resolved

    const since = new Date(Date.now() - 30 * 86_400_000).toISOString()
    const { data: assignments, error } = await db
        .from('rc_assignments')
        .select('id, title, kind, due_at, target_at, status, rc_courses(name), rc_milestones(id, title, phase, due_at, est_minutes, completed_at)')
        .eq('user_id', userId)
        .gte('due_at', since)
        .order('due_at', { ascending: true })
    if (error) return new NextResponse('Calendar unavailable', { status: 500 })

    const origin = req.nextUrl.origin
    const appUrl = `${origin}/tools/rubric-coach`
    const events: IcsEvent[] = []

    for (const a of assignments ?? []) {
        const courseRel = a.rc_courses as { name: string } | { name: string }[] | null
        const course = Array.isArray(courseRel) ? courseRel[0]?.name : courseRel?.name
        const prefix = course ? `[${course}] ` : ''
        const done = a.status === 'submitted' || a.status === 'graded'

        events.push({
            uid: `rc-due-${a.id}@avant-garde`,
            start: new Date(a.due_at),
            summary: `${prefix}DUE: ${a.title}`,
            description: `Hard deadline. Your target completion was ${new Date(a.target_at).toUTCString()}.\n${appUrl}`,
            url: appUrl,
            categories: ['Rubric Coach', 'Deadline'],
            alarms: [24 * 60, 120],
            completed: done,
        })

        events.push({
            uid: `rc-target-${a.id}@avant-garde`,
            start: new Date(a.target_at),
            summary: `${prefix}TARGET DONE: ${a.title}`,
            description: `Finish early to protect against delays. Hard due ${new Date(a.due_at).toUTCString()}.\n${appUrl}`,
            url: appUrl,
            categories: ['Rubric Coach', 'Target'],
            alarms: [24 * 60],
            completed: done,
        })

        const milestones = (a.rc_milestones ?? []) as {
            id: string
            title: string
            due_at: string
            est_minutes: number
            completed_at: string | null
        }[]
        for (const m of milestones) {
            const end = new Date(m.due_at)
            events.push({
                uid: `rc-ms-${m.id}@avant-garde`,
                start: new Date(end.getTime() - Math.min(m.est_minutes, 240) * 60_000),
                end,
                summary: `${m.completed_at ? '✓ ' : ''}${prefix}${m.title} — ${a.title}`,
                description: `Rubric Coach milestone (~${m.est_minutes} min).\n${appUrl}`,
                url: appUrl,
                categories: ['Rubric Coach', 'Milestone'],
                alarms: m.completed_at || done ? [] : [12 * 60, 60],
            })
        }
    }

    const body = buildIcsCalendar({ name: 'Rubric Coach', events })
    return new NextResponse(body, {
        status: 200,
        headers: {
            'Content-Type': 'text/calendar; charset=utf-8',
            'Content-Disposition': 'inline; filename="rubric-coach.ics"',
            'Cache-Control': 'private, max-age=300',
        },
    })
}
