"use client"

import { useEffect, useState } from 'react'
import { Copy, KeyRound, Loader2, RefreshCw, ShieldOff } from 'lucide-react'

export function CalendarSubscribe() {
    const [active, setActive] = useState<boolean | null>(null)
    const [token, setToken] = useState<string | null>(null)
    const [busy, setBusy] = useState(false)
    const [copied, setCopied] = useState<string | null>(null)

    useEffect(() => {
        fetch('/api/rubric-coach/calendar-token')
            .then((r) => r.json())
            .then((j) => setActive(Boolean(j.active)))
            .catch(() => setActive(false))
    }, [])

    async function rotate() {
        if (active && !confirm('Creating a new link disconnects existing calendar subscriptions and Siri shortcuts. Continue?')) return
        setBusy(true)
        const res = await fetch('/api/rubric-coach/calendar-token', { method: 'POST' })
        const json = await res.json()
        setBusy(false)
        if (res.ok) {
            setToken(json.token)
            setActive(true)
        }
    }

    async function revoke() {
        if (!confirm('Revoke access? Calendar feeds and Siri shortcuts will stop working.')) return
        setBusy(true)
        await fetch('/api/rubric-coach/calendar-token', { method: 'DELETE' })
        setBusy(false)
        setToken(null)
        setActive(false)
    }

    const origin = typeof window !== 'undefined' ? window.location.origin : ''
    const icsUrl = token ? `${origin}/api/rubric-coach/calendar.ics?token=${token}` : ''
    const webcalUrl = icsUrl.replace(/^https?:/, 'webcal:')
    const statusUrl = token ? `${origin}/api/rubric-coach/status?token=${token}&format=text` : ''

    function copy(label: string, value: string) {
        navigator.clipboard.writeText(value)
        setCopied(label)
        setTimeout(() => setCopied(null), 1500)
    }

    const row = (label: string, value: string) => (
        <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-white/40 mb-1">{label}</p>
            <div className="flex gap-2">
                <code className="flex-1 truncate text-xs bg-white/[0.03] border border-white/10 rounded-lg px-3 py-2">{value}</code>
                <button
                    onClick={() => copy(label, value)}
                    className="px-3 border border-white/10 rounded-lg hover:border-accent/40"
                    aria-label={`Copy ${label}`}
                >
                    {copied === label ? <span className="text-[10px] text-accent">Copied</span> : <Copy size={14} />}
                </button>
            </div>
        </div>
    )

    return (
        <section className="p-6 rounded-2xl bg-white/[0.02] border border-accent/20 space-y-5">
            <div>
                <h2 className="text-[11px] font-black uppercase tracking-[0.3em] text-accent mb-1">Calendar feed & Siri status</h2>
                <p className="text-white/40 text-xs">
                    Subscribe once and deadlines, targets, and milestones stay in sync (with reminders) in Apple, Google, or Outlook
                    calendars. The private link also powers an iPhone Siri Shortcut that reads your status aloud.
                </p>
            </div>

            {active === null ? (
                <Loader2 size={16} className="animate-spin text-accent" />
            ) : token ? (
                <div className="space-y-4">
                    <p className="text-amber-200 text-xs">Copy these now—for your security, the link is shown only once.</p>
                    {row('Calendar subscription (webcal)', webcalUrl)}
                    {row('Calendar URL (Google: “From URL”)', icsUrl)}
                    {row('Siri status URL', statusUrl)}
                    <ol className="text-xs text-white/50 list-decimal pl-5 space-y-1">
                        <li>Shortcuts app → New Shortcut → add “Get Contents of URL” with the Siri status URL.</li>
                        <li>Add “Speak Text” using the contents.</li>
                        <li>Name it “Rubric status” and ask Siri: “Rubric status”.</li>
                    </ol>
                </div>
            ) : (
                <p className="text-white/50 text-xs">
                    {active ? 'A private link is active. Generate a new one to view it again (the old link stops working).' : 'No private link yet.'}
                </p>
            )}

            <div className="flex flex-wrap gap-3">
                <button
                    onClick={rotate}
                    disabled={busy}
                    className="inline-flex items-center gap-2 px-4 py-2 bg-white text-black hover:bg-accent rounded-lg text-xs font-black uppercase tracking-widest disabled:opacity-40"
                >
                    {active ? <RefreshCw size={14} /> : <KeyRound size={14} />} {active ? 'New private link' : 'Create private link'}
                </button>
                {active && (
                    <button
                        onClick={revoke}
                        disabled={busy}
                        className="inline-flex items-center gap-2 px-4 py-2 border border-white/10 hover:border-red-400/40 rounded-lg text-xs font-bold uppercase tracking-widest"
                    >
                        <ShieldOff size={14} /> Revoke
                    </button>
                )}
            </div>
        </section>
    )
}
