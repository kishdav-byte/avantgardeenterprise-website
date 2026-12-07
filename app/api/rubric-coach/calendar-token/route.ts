import { NextResponse } from 'next/server'
import { generateCalendarToken, hashCalendarToken, requireSessionUser } from '@/lib/rubric-coach-server'

export const dynamic = 'force-dynamic'

/** GET — whether a token exists (plaintext is never retrievable after creation). */
export async function GET() {
    const auth = await requireSessionUser()
    if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    const { data } = await auth.db
        .from('rc_calendar_tokens')
        .select('created_at, last_used_at, revoked_at')
        .eq('user_id', auth.userId)
        .maybeSingle()
    return NextResponse.json({ active: Boolean(data && !data.revoked_at), token: data ?? null })
}

/** POST — create or rotate. Returns the plaintext token ONCE. */
export async function POST() {
    const auth = await requireSessionUser()
    if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })

    const token = generateCalendarToken()
    const { error } = await auth.db.from('rc_calendar_tokens').upsert(
        {
            user_id: auth.userId,
            token_hash: hashCalendarToken(token),
            created_at: new Date().toISOString(),
            last_used_at: null,
            revoked_at: null,
        },
        { onConflict: 'user_id' }
    )
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ token })
}

/** DELETE — revoke (calendar subscriptions and Siri shortcuts stop working). */
export async function DELETE() {
    const auth = await requireSessionUser()
    if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    const { error } = await auth.db
        .from('rc_calendar_tokens')
        .update({ revoked_at: new Date().toISOString() })
        .eq('user_id', auth.userId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
}
