"use client"

import { useState } from 'react'
import { CheckCircle2, Loader2, ShieldCheck, Sparkles } from 'lucide-react'
import {
    OUTLINE_STAGES,
    estimatePages,
    getOutlineBlocksForStage,
    type AssignmentWithRelations,
    type OutlineBlockKey,
    type RcDraftAudit,
    type RcDraftSection,
    type RcOutlineSection,
    type RcSource,
    type RubricAuditResult,
} from '@/lib/rubric-coach-types'
import { fmtDateTime } from './format'

const ALIGNMENT_BADGE: Record<RubricAuditResult['overall_alignment'], { label: string; cls: string }> = {
    needs_attention: { label: 'Needs Attention', cls: 'bg-amber-500/15 text-amber-200 border-amber-500/30' },
    on_track: { label: 'On Track', cls: 'bg-sky-500/15 text-sky-200 border-sky-500/30' },
    strong_alignment: { label: 'Strong Alignment', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
}

const ITEM_BADGE: Record<'aligned' | 'partial' | 'gap', { label: string; cls: string }> = {
    aligned: { label: 'Aligned', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
    partial: { label: 'Partial', cls: 'bg-amber-500/15 text-amber-200 border-amber-500/30' },
    gap: { label: 'Gap', cls: 'bg-red-500/15 text-red-200 border-red-500/30' },
}

export function RubricAuditPanel({
    assignment,
    sections,
    sources,
    drafts,
    latestAudit,
    isSelfAuditDone,
    togglingSelfAudit,
    onAuditSaved,
    onToggleSelfAuditDone,
}: {
    assignment: AssignmentWithRelations
    sections: RcOutlineSection[]
    sources: RcSource[]
    drafts: RcDraftSection[]
    latestAudit: RcDraftAudit | null
    isSelfAuditDone: boolean
    togglingSelfAudit: boolean
    onAuditSaved: (next: RcDraftAudit) => void
    onToggleSelfAuditDone: () => Promise<void>
}) {
    const [running, setRunning] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const outlineByKey = new Map(sections.map((s) => [s.label as OutlineBlockKey, s]))
    const draftByOutlineId = new Map(
        drafts.filter((d) => d.outline_section_id).map((d) => [d.outline_section_id as string, d])
    )

    async function runAudit() {
        setRunning(true)
        setError(null)
        try {
            const res = await fetch(`/api/rubric-coach/assignments/${assignment.id}/audit`, {
                method: 'POST',
            })
            const json = await res.json()
            if (!res.ok) throw new Error(json.error || 'Rubric audit failed')
            onAuditSaved(json.audit_record as RcDraftAudit)
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Rubric audit failed')
        } finally {
            setRunning(false)
        }
    }

    const report = latestAudit?.results ?? null
    const criteriaCount = assignment.rc_rubric_criteria?.length ?? 0

    return (
        <div className="space-y-5">
            {/* Header & Action Bar */}
            <div className="p-4 rounded-xl bg-white/[0.02] border border-white/10 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                        <p className="text-[10px] font-black uppercase tracking-widest text-accent">
                            Step 4 · Advisory Rubric &amp; Structure Audit
                        </p>
                        <p className="text-xs text-white/50 mt-1 max-w-2xl">
                            Checks your 4-stage outline, mapped sources, and section drafts against{' '}
                            {criteriaCount > 0 ? `your ${criteriaCount} rubric criteria` : '4-stage structural targets'}—advisory
                            diagnostics only, never generating essay text or outlines.
                        </p>
                    </div>
                    {latestAudit && (
                        <span className="text-[11px] text-white/40 shrink-0">
                            Last checked {fmtDateTime(latestAudit.created_at)}
                        </span>
                    )}
                </div>

                {/* Live 4-Stage Balance Snapshot */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1">
                    {OUTLINE_STAGES.map((stage) => {
                        const specs = getOutlineBlocksForStage(stage.key)
                        let outlined = 0
                        let words = 0
                        let sourced = 0
                        for (const sp of specs) {
                            const sec = outlineByKey.get(sp.key)
                            const dr = sec ? draftByOutlineId.get(sec.id) : undefined
                            if (sec && (sec.claim ?? '').trim().length > 0) outlined++
                            if (dr) words += dr.word_count
                            if (
                                sec &&
                                sources.some((src) => {
                                    const ids = src.cited_in_section_ids ?? []
                                    return ids.includes(sec.id) || (dr ? ids.includes(dr.id) : false)
                                })
                            ) {
                                sourced++
                            }
                        }
                        const isResearch = stage.key === 'pros' || stage.key === 'cons'
                        return (
                            <div key={stage.key} className="p-3 rounded-xl bg-black/25 border border-white/5 space-y-1">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-accent truncate">
                                    {stage.number}. {stage.title.split('—')[0].trim()}
                                </p>
                                <p className="text-xs font-semibold text-white">
                                    ~{estimatePages(words)} pp{' '}
                                    <span className="text-white/40 font-normal">/ {stage.pageTarget.replace(' total', '')}</span>
                                </p>
                                <p className="text-[11px] text-white/45">
                                    {outlined}/{specs.length} outlined
                                    {isResearch ? ` · ${sourced}/${specs.length} sourced` : ''}
                                </p>
                            </div>
                        )
                    })}
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <button
                        type="button"
                        disabled={running}
                        onClick={runAudit}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-accent/40 bg-accent/10 hover:bg-accent/20 text-accent text-xs font-bold uppercase tracking-wider disabled:opacity-40"
                    >
                        {running ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                        {report ? 'Re-Run Advisory Rubric Audit' : 'Run Advisory Rubric Audit'}
                    </button>

                    <button
                        type="button"
                        disabled={togglingSelfAudit}
                        onClick={onToggleSelfAuditDone}
                        className={`ml-auto inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-black uppercase tracking-widest transition-colors disabled:opacity-40 ${
                            isSelfAuditDone
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                : 'bg-white text-black hover:bg-accent'
                        }`}
                    >
                        {togglingSelfAudit ? (
                            <Loader2 size={13} className="animate-spin" />
                        ) : (
                            <CheckCircle2 size={13} />
                        )}
                        {isSelfAuditDone ? 'Self-Audit Complete' : 'Mark Self-Audit Complete'}
                    </button>
                </div>

                {error && <p className="text-xs text-red-300">{error}</p>}
            </div>

            {/* Audit Results */}
            {report ? (
                <div className="space-y-3.5">
                    <div className="p-4 rounded-xl bg-white/[0.03] border border-accent/25 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-[10px] font-black uppercase tracking-widest text-accent inline-flex items-center gap-1.5">
                                <ShieldCheck size={13} />
                                Advisory Alignment Report
                                {report.provider === 'heuristic' ? ' · Rule-Based Audit' : ''}
                            </p>
                            <span
                                className={`px-2.5 py-0.5 rounded-full border text-[10px] font-bold uppercase tracking-wider ${
                                    ALIGNMENT_BADGE[report.overall_alignment].cls
                                }`}
                            >
                                {ALIGNMENT_BADGE[report.overall_alignment].label}
                            </span>
                        </div>
                        <p className="text-xs text-white/85">{report.summary}</p>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1 text-xs">
                            <div className="p-2.5 rounded-lg bg-black/25 border border-white/5">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-white/45">
                                    4-Stage Pacing &amp; Length Balance
                                </p>
                                <p className="text-white/75 mt-0.5">{report.stage_balance}</p>
                            </div>
                            <div className="p-2.5 rounded-lg bg-black/25 border border-white/5">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-white/45">
                                    Source &amp; Citation Alignment
                                </p>
                                <p className="text-white/75 mt-0.5">{report.source_alignment}</p>
                            </div>
                        </div>
                    </div>

                    <div className="space-y-2.5">
                        {report.criteria_checks.map((item, idx) => {
                            const badge = ITEM_BADGE[item.alignment]
                            return (
                                <div
                                    key={`${item.name}-${idx}`}
                                    className="p-3.5 rounded-xl bg-white/[0.02] border border-white/10 space-y-1.5 text-xs"
                                >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div className="flex items-center gap-2">
                                            <p className="font-bold text-white/95">{item.name}</p>
                                            {item.weight_label && (
                                                <span className="text-[11px] text-accent font-semibold">
                                                    {item.weight_label}
                                                </span>
                                            )}
                                        </div>
                                        <span
                                            className={`px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase tracking-wider ${badge.cls}`}
                                        >
                                            {badge.label}
                                        </span>
                                    </div>
                                    <p className="text-white/75">{item.observation}</p>
                                    <p className="text-white/60">
                                        <span className="text-white/40 uppercase text-[10px] font-bold tracking-wider mr-1.5">
                                            Next check:
                                        </span>
                                        {item.action_needed}
                                    </p>
                                    <p className="text-accent/90 italic">Self-audit question: {item.coaching_question}</p>
                                </div>
                            )
                        })}
                    </div>
                </div>
            ) : (
                <div className="p-6 rounded-xl border border-dashed border-white/10 text-center text-xs text-white/45">
                    Run the advisory audit above whenever you want an alignment check across your rubric criteria, 4-stage
                    page targets, and mapped sources.
                </div>
            )}
        </div>
    )
}
