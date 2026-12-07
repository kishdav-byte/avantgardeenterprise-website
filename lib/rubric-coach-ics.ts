/**
 * Minimal RFC 5545 iCalendar builder for the Rubric Coach subscription feed.
 * Handles escaping, 75-octet line folding, UTC timestamps, and VALARM reminders.
 */

export interface IcsEvent {
    uid: string
    start: Date
    /** Defaults to start + 30 minutes. */
    end?: Date
    summary: string
    description?: string
    url?: string
    categories?: string[]
    /** Minutes before start to fire alarms. */
    alarms?: number[]
    completed?: boolean
}

export function escapeIcsText(value: string): string {
    return value
        .replace(/\\/g, '\\\\')
        .replace(/\r?\n/g, '\\n')
        .replace(/,/g, '\\,')
        .replace(/;/g, '\\;')
}

export function formatIcsDate(d: Date): string {
    return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
}

/** Fold a content line to 75 octets (UTF-8 safe) per RFC 5545 §3.1. */
export function foldIcsLine(line: string): string {
    const encoder = new TextEncoder()
    if (encoder.encode(line).length <= 75) return line
    const parts: string[] = []
    let current = ''
    let currentBytes = 0
    for (const ch of line) {
        const b = encoder.encode(ch).length
        const limit = parts.length === 0 ? 75 : 74 // continuation lines start with a space
        if (currentBytes + b > limit) {
            parts.push(current)
            current = ''
            currentBytes = 0
        }
        current += ch
        currentBytes += b
    }
    if (current) parts.push(current)
    return parts.join('\r\n ')
}

export function buildIcsCalendar(opts: { name: string; events: IcsEvent[]; now?: Date }): string {
    const stamp = formatIcsDate(opts.now ?? new Date())
    const lines: string[] = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Avant-Garde Enterprise//Rubric Coach//EN',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        `X-WR-CALNAME:${escapeIcsText(opts.name)}`,
        'X-PUBLISHED-TTL:PT1H',
        'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    ]

    for (const ev of opts.events) {
        const end = ev.end ?? new Date(ev.start.getTime() + 30 * 60_000)
        lines.push('BEGIN:VEVENT')
        lines.push(`UID:${ev.uid}`)
        lines.push(`DTSTAMP:${stamp}`)
        lines.push(`DTSTART:${formatIcsDate(ev.start)}`)
        lines.push(`DTEND:${formatIcsDate(end)}`)
        lines.push(`SUMMARY:${escapeIcsText(ev.summary)}`)
        if (ev.description) lines.push(`DESCRIPTION:${escapeIcsText(ev.description)}`)
        if (ev.url) lines.push(`URL:${ev.url}`)
        if (ev.categories?.length) lines.push(`CATEGORIES:${ev.categories.map(escapeIcsText).join(',')}`)
        lines.push('TRANSP:TRANSPARENT')
        if (ev.completed) lines.push('STATUS:CANCELLED')
        if (!ev.completed) {
            for (const minutes of ev.alarms ?? []) {
                lines.push('BEGIN:VALARM')
                lines.push('ACTION:DISPLAY')
                lines.push(`DESCRIPTION:${escapeIcsText(ev.summary)}`)
                lines.push(`TRIGGER:-PT${Math.max(0, Math.round(minutes))}M`)
                lines.push('END:VALARM')
            }
        }
        lines.push('END:VEVENT')
    }

    lines.push('END:VCALENDAR')
    return lines.map(foldIcsLine).join('\r\n') + '\r\n'
}
