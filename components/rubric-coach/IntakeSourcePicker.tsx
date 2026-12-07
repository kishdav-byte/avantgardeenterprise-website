"use client"

import { useRef, useState } from 'react'
import { Camera, FileUp, Loader2, ClipboardPaste } from 'lucide-react'

/**
 * Shared input picker for syllabus and rubric intake: mobile camera, document
 * upload (PDF/DOCX/TXT), or paste. Posts to /api/rubric-coach/intake.
 */
export function IntakeSourcePicker<T>({
    mode,
    onResult,
}: {
    mode: 'syllabus' | 'rubric'
    onResult: (result: T) => void
}) {
    const cameraRef = useRef<HTMLInputElement>(null)
    const fileRef = useRef<HTMLInputElement>(null)
    const [pasteOpen, setPasteOpen] = useState(false)
    const [text, setText] = useState('')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)

    async function send(init: RequestInit) {
        setBusy(true)
        setError(null)
        try {
            const res = await fetch('/api/rubric-coach/intake', { method: 'POST', ...init })
            const json = await res.json()
            if (!res.ok) throw new Error(json.error || 'Extraction failed')
            onResult(json as T)
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Extraction failed')
        } finally {
            setBusy(false)
        }
    }

    function onFile(e: React.ChangeEvent<HTMLInputElement>) {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (!file) return
        const form = new FormData()
        form.append('mode', mode)
        form.append('file', file)
        send({ body: form })
    }

    const btn =
        'flex flex-col items-center justify-center gap-2 p-5 rounded-xl border border-white/10 hover:border-accent/40 text-xs font-bold uppercase tracking-widest disabled:opacity-40'

    return (
        <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
                <button className={btn} disabled={busy} onClick={() => cameraRef.current?.click()}>
                    <Camera size={20} className="text-accent" /> Photo
                </button>
                <button className={btn} disabled={busy} onClick={() => fileRef.current?.click()}>
                    <FileUp size={20} className="text-accent" /> Document
                </button>
                <button className={btn} disabled={busy} onClick={() => setPasteOpen((v) => !v)}>
                    <ClipboardPaste size={20} className="text-accent" /> Paste
                </button>
            </div>
            <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={onFile} />
            <input
                ref={fileRef}
                type="file"
                accept=".pdf,.docx,.txt,.md,image/*,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
                hidden
                onChange={onFile}
            />

            {pasteOpen && (
                <div className="space-y-2">
                    <textarea
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                        rows={8}
                        placeholder={
                            mode === 'syllabus'
                                ? 'Paste your course schedule (assignments, quizzes, exams, due dates, weights)…'
                                : 'Paste the rubric and assignment prompt…'
                        }
                        className="w-full bg-white/[0.03] border border-white/10 rounded-xl p-4 text-sm focus:outline-none focus:border-accent/50"
                    />
                    <button
                        disabled={busy || text.trim().length < 10}
                        onClick={() =>
                            send({
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ mode, text }),
                            })
                        }
                        className="px-5 py-2.5 bg-white text-black hover:bg-accent rounded-lg text-xs font-black uppercase tracking-widest disabled:opacity-40"
                    >
                        Extract
                    </button>
                </div>
            )}

            {busy && (
                <p className="text-accent text-sm flex items-center gap-2">
                    <Loader2 size={14} className="animate-spin" /> Reading your {mode}…
                </p>
            )}
            {error && <p className="text-red-300 text-sm">{error}</p>}
        </div>
    )
}
