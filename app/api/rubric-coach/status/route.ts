import { NextRequest, NextResponse } from 'next/server'
import { computeStatus, requireSessionUser, resolveCalendarToken } from '@/lib/rubric-coach-server'

export const dynamic = 'force-dynamic'

/**
 * GET /api/rubric-coach/status
 * Auth: cookie session (in-app card) OR ?token= (Siri Shortcut / widgets).
 * ?format=text returns just the speakable sentence for "Speak Text".
 */
export async function GET(req: NextRequest) {
    const token = req.nextUrl.searchParams.get('token')
    const auth = token ? await resolveCalendarToken(token) : await requireSessionUser()
    if (!auth) {
        return NextResponse.json({ error: token ? 'Invalid or revoked token' : 'Authentication required' }, { status: 401 })
    }

    try {
        const status = await computeStatus(auth.db, auth.userId)
        if (req.nextUrl.searchParams.get('format') === 'text') {
            return new NextResponse(status.speech, {
                headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
            })
        }
        return NextResponse.json(status, { headers: { 'Cache-Control': 'no-store' } })
    } catch (error) {
        console.error('Rubric Coach status error:', error)
        return NextResponse.json({ error: 'Status unavailable' }, { status: 500 })
    }
}
