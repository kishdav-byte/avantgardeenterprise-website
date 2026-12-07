/** Client-side formatting helpers for Rubric Coach components. */

export function fmtDateTime(iso: string): string {
    return new Date(iso).toLocaleString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
    })
}

export function fmtDay(iso: string): string {
    return new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
}

export function relative(iso: string): string {
    const h = (new Date(iso).getTime() - Date.now()) / 3_600_000
    if (h < 0) {
        const ago = Math.abs(h)
        return ago < 24 ? `${Math.round(ago)}h overdue` : `${Math.round(ago / 24)}d overdue`
    }
    if (h < 24) return `in ${Math.max(1, Math.round(h))}h`
    return `in ${Math.round(h / 24)}d`
}

/** ISO string → value for <input type="datetime-local"> in local time. */
export function toLocalInput(iso: string | null | undefined): string {
    if (!iso) return ''
    const d = new Date(iso)
    if (Number.isNaN(d.getTime())) return ''
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** <input type="datetime-local"> value → ISO string with offset (UTC). */
export function fromLocalInput(value: string): string | null {
    if (!value) return null
    const d = new Date(value)
    return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

export const PHASE_LABEL: Record<string, string> = {
    rubric_lock: 'Rubric/Topic',
    research: 'Research',
    outline: 'Outline',
    drafting: 'Drafting',
    self_audit: 'Self-Audit',
    study: 'Study',
    submit: 'Submit',
}

export const inputClass =
    'w-full bg-white/[0.03] border border-white/10 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-accent/50'
