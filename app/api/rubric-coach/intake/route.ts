import { NextRequest, NextResponse } from 'next/server'
import mammoth from 'mammoth'
import { requireSessionUser, normalizeDueDate, safeTimezone } from '@/lib/rubric-coach-server'
import { extractRubric, extractSyllabus, type IntakeInput } from '@/lib/rubric-coach-ai'
import { defaultBufferFor } from '@/lib/rubric-coach-schedule'
import { RC_DAILY_INTAKE_LIMIT, type IntakeSource } from '@/lib/rubric-coach-types'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MAX_BYTES = 10 * 1024 * 1024
const MAX_TEXT_CHARS = 60_000
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']
const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

/**
 * POST /api/rubric-coach/intake
 * Extracts (does NOT save) a schedule or rubric from a photo, document, or pasted text.
 * multipart: file, mode ('syllabus' | 'rubric')   — or —   JSON: { mode, text }
 */
export async function POST(req: NextRequest) {
    const auth = await requireSessionUser()
    if (!auth) return NextResponse.json({ error: 'Authentication required' }, { status: 401 })
    const { userId, db } = auth

    // Daily rate limit
    const dayAgo = new Date(Date.now() - 86_400_000).toISOString()
    const { count } = await db
        .from('rc_usage')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('action', 'intake')
        .gte('created_at', dayAgo)
    if ((count ?? 0) >= RC_DAILY_INTAKE_LIMIT) {
        return NextResponse.json(
            { error: `Daily extraction limit (${RC_DAILY_INTAKE_LIMIT}) reached. You can still add items manually.` },
            { status: 429 }
        )
    }

    let mode: string | null = null
    let input: IntakeInput
    let source: IntakeSource

    try {
        const contentType = req.headers.get('content-type') || ''
        if (contentType.includes('multipart/form-data')) {
            const form = await req.formData()
            mode = String(form.get('mode') || '')
            const file = form.get('file')
            if (!(file instanceof File)) return NextResponse.json({ error: 'No file uploaded' }, { status: 400 })
            if (file.size > MAX_BYTES) return NextResponse.json({ error: 'File too large (10 MB max)' }, { status: 413 })

            const buf = Buffer.from(await file.arrayBuffer())
            const type = file.type || ''
            const name = file.name.toLowerCase()

            if (IMAGE_TYPES.includes(type)) {
                input = { type: 'binary', mimeType: type, base64: buf.toString('base64') }
                source = 'photo'
            } else if (type === 'application/pdf' || name.endsWith('.pdf')) {
                input = { type: 'binary', mimeType: 'application/pdf', base64: buf.toString('base64') }
                source = 'document'
            } else if (type === DOCX_TYPE || name.endsWith('.docx')) {
                const { value } = await mammoth.extractRawText({ buffer: buf })
                input = { type: 'text', text: value.slice(0, MAX_TEXT_CHARS) }
                source = 'document'
            } else if (type.startsWith('text/') || name.endsWith('.txt') || name.endsWith('.md')) {
                input = { type: 'text', text: buf.toString('utf8').slice(0, MAX_TEXT_CHARS) }
                source = 'document'
            } else {
                return NextResponse.json(
                    { error: 'Unsupported file type. Use a photo, PDF, DOCX, or text file.' },
                    { status: 415 }
                )
            }
        } else {
            const body = await req.json()
            mode = String(body?.mode || '')
            const text = typeof body?.text === 'string' ? body.text.trim() : ''
            if (text.length < 10) return NextResponse.json({ error: 'Paste more text to extract from' }, { status: 400 })
            input = { type: 'text', text: text.slice(0, MAX_TEXT_CHARS) }
            source = 'paste'
        }

        if (input.type === 'text' && input.text.trim().length < 10) {
            return NextResponse.json({ error: 'No readable text found in that document' }, { status: 422 })
        }
        if (mode !== 'syllabus' && mode !== 'rubric') {
            return NextResponse.json({ error: "mode must be 'syllabus' or 'rubric'" }, { status: 400 })
        }

        const { data: profile } = await db.from('rc_profiles').select('timezone').eq('user_id', userId).maybeSingle()
        const tz = safeTimezone(profile?.timezone)

        await db.from('rc_usage').insert({ user_id: userId, action: 'intake' })

        if (mode === 'syllabus') {
            const result = await extractSyllabus(input, { today: new Date().toISOString().slice(0, 10), timezone: tz })
            const items = result.items.map((item) => ({
                ...item,
                due_at: normalizeDueDate(item.due_date, tz),
                buffer_hours: defaultBufferFor(item.kind),
            }))
            const warnings = [...result.warnings]
            const unresolved = items.filter((i) => !i.due_at).length
            if (unresolved) warnings.push(`${unresolved} item(s) have unreadable dates—set them before saving.`)
            return NextResponse.json({ mode, source, course: result.course ?? null, items, warnings })
        }

        const rubric = await extractRubric(input)
        return NextResponse.json({ mode, source, rubric })
    } catch (error) {
        console.error('Rubric Coach intake error:', error)
        const message = error instanceof Error ? error.message : 'Extraction failed'
        return NextResponse.json({ error: message }, { status: 500 })
    }
}
