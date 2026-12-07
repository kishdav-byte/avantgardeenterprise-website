import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { requireSessionUser, safeTimezone } from '@/lib/rubric-coach-server'

export const dynamic = 'force-dynamic'

const profileSchema = z.object({
    timezone: z.string().min(1).max(64).optional(),
    default_buffer_hours: z.number().int().min(0).max(336).optional(),
})

/** GET /api/rubric-coach/profile */
export async function GET() {
    const auth = await requireSessionUser()
    if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    const { data } = await auth.db.from('rc_profiles').select('*').eq('user_id', auth.userId).maybeSingle()
    return NextResponse.json({ profile: data })
}

/** PUT /api/rubric-coach/profile — upsert timezone / default buffer */
export async function PUT(req: NextRequest) {
    const auth = await requireSessionUser()
    if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    const parsed = profileSchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Invalid profile' }, { status: 400 })

    const row: Record<string, unknown> = { user_id: auth.userId }
    if (parsed.data.timezone) row.timezone = safeTimezone(parsed.data.timezone)
    if (parsed.data.default_buffer_hours !== undefined) row.default_buffer_hours = parsed.data.default_buffer_hours

    const { data, error } = await auth.db.from('rc_profiles').upsert(row, { onConflict: 'user_id' }).select().single()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ profile: data })
}
