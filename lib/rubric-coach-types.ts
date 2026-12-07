import { z } from 'zod'

// -----------------------------------------------------------------------------
// Enums
// -----------------------------------------------------------------------------
export const ASSIGNMENT_KINDS = ['paper', 'quiz', 'exam', 'project', 'homework', 'other'] as const
export type AssignmentKind = (typeof ASSIGNMENT_KINDS)[number]

export const CITATION_STYLES = ['MLA', 'APA', 'Chicago'] as const
export type CitationStyle = (typeof CITATION_STYLES)[number]

export const MILESTONE_PHASES = ['rubric_lock', 'research', 'outline', 'drafting', 'self_audit', 'study', 'submit'] as const
export type MilestonePhase = (typeof MILESTONE_PHASES)[number]

export const INTAKE_SOURCES = ['photo', 'document', 'paste', 'manual'] as const
export type IntakeSource = (typeof INTAKE_SOURCES)[number]

export const ASSIGNMENT_STATUSES = ['not_started', 'in_progress', 'submitted', 'graded'] as const
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number]

/** Default buffer (hours before hard due date) by kind. */
export const DEFAULT_BUFFER_HOURS: Record<AssignmentKind, number> = {
    paper: 72,
    project: 72,
    exam: 48,
    quiz: 48,
    homework: 48,
    other: 48,
}

/** Daily cap on AI-assisted intake extractions per user. */
export const RC_DAILY_INTAKE_LIMIT = 20

/** Daily cap on AI structural outline checks per user. */
export const RC_DAILY_OUTLINE_CHECK_LIMIT = 30

/** Daily cap on AI advisory rubric audits per user. */
export const RC_DAILY_AUDIT_LIMIT = 30

/** Standard double-spaced academic page estimate (250 words ≈ 1 page). */
export const WORDS_PER_PAGE = 250

export function estimatePages(words: number): number {
    if (words <= 0) return 0
    return Math.round((words / WORDS_PER_PAGE) * 10) / 10
}

// -----------------------------------------------------------------------------
// Guided 4-Stage Outline Definitions (Prompts Only — Never Generative)
// 1. Opening (~1–2 pages)
// 2. Research: Pros — 4 Outline Blocks (~3–4 pages total)
// 3. Research: Cons — 4 Outline Blocks (~3–4 pages total)
// 4. Opinion & Closing (~1–2 pages)
// -----------------------------------------------------------------------------
export const OUTLINE_STAGE_KEYS = ['opening', 'pros', 'cons', 'opinion_closing'] as const
export type OutlineStageKey = (typeof OUTLINE_STAGE_KEYS)[number]

export interface OutlineStageSpec {
    key: OutlineStageKey
    number: number
    title: string
    pageTarget: string
    minWords: number
    maxWords: number
    guidance: string
}

export const OUTLINE_STAGES: readonly OutlineStageSpec[] = [
    {
        key: 'opening',
        number: 1,
        title: 'Opening',
        pageTarget: '~1–2 pages',
        minWords: 250,
        maxWords: 500,
        guidance: 'Introduce the real-world stakes, frame the core debate neutrally, and state your guiding research question or working thesis.',
    },
    {
        key: 'pros',
        number: 2,
        title: 'Research: Pros — 4 Outline Blocks',
        pageTarget: '~3–4 pages total',
        minWords: 750,
        maxWords: 1000,
        guidance: 'Map four distinct supporting arguments (~0.75–1 page each), anchoring every block to specific evidence from your logged sources.',
    },
    {
        key: 'cons',
        number: 3,
        title: 'Research: Cons — 4 Outline Blocks',
        pageTarget: '~3–4 pages total',
        minWords: 750,
        maxWords: 1000,
        guidance: 'Map four serious counterarguments, risks, or limitations (~0.75–1 page each), steel-manning opposing evidence from your logged sources.',
    },
    {
        key: 'opinion_closing',
        number: 4,
        title: 'Opinion & Closing',
        pageTarget: '~1–2 pages',
        minWords: 250,
        maxWords: 500,
        guidance: 'Weigh the Pros against the Cons in your own voice, defend your reasoned verdict, and close with broader implications.',
    },
] as const

export const OUTLINE_BLOCK_KEYS = [
    'opening',
    'pros_1',
    'pros_2',
    'pros_3',
    'pros_4',
    'cons_1',
    'cons_2',
    'cons_3',
    'cons_4',
    'opinion_closing',
] as const
export type OutlineBlockKey = (typeof OUTLINE_BLOCK_KEYS)[number]

export interface OutlineBlockSpec {
    key: OutlineBlockKey
    stage: OutlineStageKey
    position: number
    shortTag: string
    title: string
    pageHint: string
    targetWordsMin: number
    targetWordsMax: number
    claimLabel: string
    claimPlaceholder: string
    notesLabel: string
    notesPlaceholder: string
    expectsSources: boolean
    prompts: string[]
}

export const OUTLINE_BLOCK_SPECS: readonly OutlineBlockSpec[] = [
    {
        key: 'opening',
        stage: 'opening',
        position: 0,
        shortTag: 'Opening',
        title: 'Opening — Hook, Context & Guiding Thesis',
        pageHint: '~1–2 pages (250–500 words)',
        targetWordsMin: 250,
        targetWordsMax: 500,
        claimLabel: 'Working Thesis / Central Question',
        claimPlaceholder: 'State the central tension and your guiding thesis or research question in your own words…',
        notesLabel: 'Hook, Background & Roadmap Notes',
        notesPlaceholder: 'What real-world stakes open the paper, what terms/history need defining, and how will you preview Pros vs. Cons?',
        expectsSources: false,
        prompts: [
            'What concrete event, tension, or real-world problem makes this issue matter right now?',
            'What essential background or definitions does an unfamiliar reader need in the first 1–2 pages?',
            'Does your guiding thesis or research question set up both the Pros and Cons fairly while answering the prompt?',
        ],
    },
    {
        key: 'pros_1',
        stage: 'pros',
        position: 1,
        shortTag: 'Pro 1',
        title: 'Pro Block 1 — Primary Supporting Claim',
        pageHint: '~0.75–1 page (190–250 words)',
        targetWordsMin: 190,
        targetWordsMax: 250,
        claimLabel: 'Pro 1 Topic Claim',
        claimPlaceholder: 'State the single strongest argument in favor…',
        notesLabel: 'Key Evidence & Reasoning Plan',
        notesPlaceholder: 'Which detail, statistic, or quote from your linked source proves this point, and how will you explain why?',
        expectsSources: true,
        prompts: [
            'What is the single most compelling reason advocates support this position?',
            'Which specific evidence or page from your linked source anchors this block?',
            'How will you explain the mechanism (why this evidence proves the benefit) in your own analysis?',
        ],
    },
    {
        key: 'pros_2',
        stage: 'pros',
        position: 2,
        shortTag: 'Pro 2',
        title: 'Pro Block 2 — Empirical Evidence or Case Study',
        pageHint: '~0.75–1 page (190–250 words)',
        targetWordsMin: 190,
        targetWordsMax: 250,
        claimLabel: 'Pro 2 Topic Claim',
        claimPlaceholder: 'State a distinct empirical or real-world case argument in favor…',
        notesLabel: 'Data / Case Study & Analysis Plan',
        notesPlaceholder: 'Note the concrete study, historical example, or dataset you will unpack…',
        expectsSources: true,
        prompts: [
            'What measurable study, real-world case, or historical precedent demonstrates this working in practice?',
            'What context about the study or case makes the evidence credible?',
            'How does Pro 2 add new proof rather than repeating Pro 1?',
        ],
    },
    {
        key: 'pros_3',
        stage: 'pros',
        position: 3,
        shortTag: 'Pro 3',
        title: 'Pro Block 3 — Stakeholder or Systemic Benefit',
        pageHint: '~0.75–1 page (190–250 words)',
        targetWordsMin: 190,
        targetWordsMax: 250,
        claimLabel: 'Pro 3 Topic Claim',
        claimPlaceholder: 'State who benefits or what broader problem this solves…',
        notesLabel: 'Stakeholder Evidence & Reasoning Plan',
        notesPlaceholder: 'Note which group, institution, or system benefits and the supporting source detail…',
        expectsSources: true,
        prompts: [
            'Which stakeholders, communities, or institutions gain the most—and in what concrete way?',
            'Which logged source substantiates this broader impact?',
            'How does this angle connect back to the rubric criteria and central question?',
        ],
    },
    {
        key: 'pros_4',
        stage: 'pros',
        position: 4,
        shortTag: 'Pro 4',
        title: 'Pro Block 4 — Long-Term Upside or Pro Synthesis',
        pageHint: '~0.75–1 page (190–250 words)',
        targetWordsMin: 190,
        targetWordsMax: 250,
        claimLabel: 'Pro 4 Topic Claim',
        claimPlaceholder: 'State the fourth distinct supporting angle or long-term upside…',
        notesLabel: 'Evidence & Transition to Cons',
        notesPlaceholder: 'Note your supporting evidence and how you will pivot smoothly into the counterarguments…',
        expectsSources: true,
        prompts: [
            'What long-term advantage, ethical principle, or fourth pillar completes the strongest case in favor?',
            'Where did multiple pro sources in your research notebook converge on this conclusion?',
            'How will the end of this block pivot naturally toward the strongest criticisms (Cons)?',
        ],
    },
    {
        key: 'cons_1',
        stage: 'cons',
        position: 5,
        shortTag: 'Con 1',
        title: 'Con Block 1 — Primary Objection or Risk',
        pageHint: '~0.75–1 page (190–250 words)',
        targetWordsMin: 190,
        targetWordsMax: 250,
        claimLabel: 'Con 1 Topic Claim',
        claimPlaceholder: 'State the sharpest, most credible criticism or risk…',
        notesLabel: 'Counter-Evidence & Analysis Plan',
        notesPlaceholder: 'Which critical source anchors this objection, and what specific risk or flaw does it expose?',
        expectsSources: true,
        prompts: [
            'What is the strongest, good-faith objection that serious critics raise?',
            'Which logged source provides hard evidence for this criticism?',
            'Are you representing this counterargument at its strongest ("steel-manning") rather than as a straw man?',
        ],
    },
    {
        key: 'cons_2',
        stage: 'cons',
        position: 6,
        shortTag: 'Con 2',
        title: 'Con Block 2 — Counter-Data or Failure Case',
        pageHint: '~0.75–1 page (190–250 words)',
        targetWordsMin: 190,
        targetWordsMax: 250,
        claimLabel: 'Con 2 Topic Claim',
        claimPlaceholder: 'State where empirical results fell short, backfired, or contradicted Pro claims…',
        notesLabel: 'Failure Case / Conflicting Data Plan',
        notesPlaceholder: 'Note where your research notebook showed authors disagreeing on the data or outcomes…',
        expectsSources: true,
        prompts: [
            'Where did your external research notebook reveal conflicting studies, failed trials, or counter-examples?',
            'Why do researchers or practitioners disagree with the interpretation in your Pros section?',
            'What specific detail from your linked source illustrates this failure or limitation?',
        ],
    },
    {
        key: 'cons_3',
        stage: 'cons',
        position: 7,
        shortTag: 'Con 3',
        title: 'Con Block 3 — Costs, Trade-offs, or Unintended Consequences',
        pageHint: '~0.75–1 page (190–250 words)',
        targetWordsMin: 190,
        targetWordsMax: 250,
        claimLabel: 'Con 3 Topic Claim',
        claimPlaceholder: 'State the economic, social, ethical, or practical trade-off…',
        notesLabel: 'Trade-off Evidence & Analysis Plan',
        notesPlaceholder: 'Who bears the cost or burden, and which source documents that trade-off?',
        expectsSources: true,
        prompts: [
            'Even if the benefits in Pros are real, what hidden costs, inequities, or trade-offs come attached?',
            'Who bears the downside or implementation burden?',
            'How does this distinct trade-off deepen—rather than duplicate—Cons 1 and 2?',
        ],
    },
    {
        key: 'cons_4',
        stage: 'cons',
        position: 8,
        shortTag: 'Con 4',
        title: 'Con Block 4 — Structural Limits & Unresolved Questions',
        pageHint: '~0.75–1 page (190–250 words)',
        targetWordsMin: 190,
        targetWordsMax: 250,
        claimLabel: 'Con 4 Topic Claim',
        claimPlaceholder: 'State the fourth limitation, boundary condition, or unresolved risk…',
        notesLabel: 'Evidence & Bridge to Your Verdict',
        notesPlaceholder: 'What limit remains unresolved, setting up your weighed judgment in Opinion & Closing?',
        expectsSources: true,
        prompts: [
            'What boundary condition or structural limit prevents a simple, one-sided answer?',
            'Which logged source highlights this remaining uncertainty or constraint?',
            'How does finishing the Cons here tee up the exact tension your Opinion & Closing will judge?',
        ],
    },
    {
        key: 'opinion_closing',
        stage: 'opinion_closing',
        position: 9,
        shortTag: 'Closing',
        title: 'Opinion & Closing — Weighed Verdict & Implications',
        pageHint: '~1–2 pages (250–500 words)',
        targetWordsMin: 250,
        targetWordsMax: 500,
        claimLabel: 'Your Weighed Verdict / Final Position',
        claimPlaceholder: 'State your reasoned judgment after weighing all 4 Pros against all 4 Cons…',
        notesLabel: 'Weighing Criteria, Safeguards & Closing Takeaway',
        notesPlaceholder: 'Explain WHY one side (or a qualified middle path) wins out, how you address the strongest Con, and the final "so what?"…',
        expectsSources: false,
        prompts: [
            'Weighing the 4 Pros against the 4 Cons, what is your own reasoned verdict—and what standard tipped the scale?',
            'How does your position account for or mitigate the strongest Con you just documented, instead of ignoring it?',
            'What broader takeaway, recommendation, or future question closes the paper (~1–2 pages) and satisfies every rubric criterion?',
        ],
    },
] as const

export function getOutlineBlockSpec(key: string): OutlineBlockSpec | undefined {
    return OUTLINE_BLOCK_SPECS.find((s) => s.key === key)
}

export function getOutlineBlocksForStage(stage: OutlineStageKey): OutlineBlockSpec[] {
    return OUTLINE_BLOCK_SPECS.filter((s) => s.stage === stage)
}

// -----------------------------------------------------------------------------
// Row types (mirror setup_rubric_coach.sql)
// -----------------------------------------------------------------------------
export interface RcCourse {
    id: string
    user_id: string
    name: string
    term: string | null
    instructor: string | null
    level: 'high_school' | 'college'
    created_at: string
}

export interface RcAssignment {
    id: string
    user_id: string
    course_id: string | null
    title: string
    kind: AssignmentKind
    description: string | null
    due_at: string
    points: number | null
    weight_pct: number | null
    topic: string | null
    topic_locked: boolean
    citation_style: CitationStyle | null
    buffer_hours: number
    target_at: string
    status: AssignmentStatus
    intake_source: IntakeSource
    created_at: string
    updated_at: string
}

export interface RubricLevel {
    label: string
    points?: number | null
    descriptor?: string | null
}

export interface RcRubricCriterion {
    id: string
    user_id: string
    assignment_id: string
    name: string
    weight_pct: number | null
    points: number | null
    plain_language: string | null
    levels: RubricLevel[]
    position: number
    created_at: string
}

export interface RcMilestone {
    id: string
    user_id: string
    assignment_id: string
    phase: MilestonePhase
    title: string
    due_at: string
    est_minutes: number
    completed_at: string | null
    position: number
    created_at: string
}

export interface RcSource {
    id: string
    user_id: string
    assignment_id: string
    author: string | null
    title: string
    container: string | null
    published_on: string | null
    url: string | null
    doi: string | null
    notes: string | null
    cited_in_section_ids: string[]
    created_at: string
}

export interface RcOutlineSection {
    id: string
    user_id: string
    assignment_id: string
    label: string
    position: number
    guiding_questions: string[]
    student_notes: string | null
    claim: string | null
    created_at: string
    updated_at: string
}

export interface RcDraftSection {
    id: string
    user_id: string
    assignment_id: string
    outline_section_id: string | null
    label: string
    position: number
    content: string
    word_count: number
    created_at: string
    updated_at: string
}

export type AssignmentWithRelations = RcAssignment & {
    rc_milestones?: RcMilestone[]
    rc_rubric_criteria?: RcRubricCriterion[]
    rc_courses?: Pick<RcCourse, 'id' | 'name'> | null
}

// -----------------------------------------------------------------------------
// Extraction schemas (AI output + client save payloads)
// -----------------------------------------------------------------------------
const nullableNumber = z.preprocess(
    (v) => (v === '' || v === undefined ? null : typeof v === 'string' ? Number(v) : v),
    z.number().finite().nullable()
)

export const extractedScheduleItemSchema = z.object({
    title: z.string().min(1).max(300),
    kind: z.enum(ASSIGNMENT_KINDS).catch('other'),
    due_date: z.string().min(1), // ISO date or datetime
    points: nullableNumber.optional().default(null),
    weight_pct: nullableNumber.optional().default(null),
    description: z.string().max(2000).nullable().optional().default(null),
})
export type ExtractedScheduleItem = z.infer<typeof extractedScheduleItemSchema>

export const extractedSyllabusSchema = z.object({
    course: z
        .object({
            name: z.string().max(200).nullable().optional(),
            term: z.string().max(100).nullable().optional(),
            instructor: z.string().max(200).nullable().optional(),
        })
        .nullable()
        .optional(),
    items: z.array(extractedScheduleItemSchema).max(200),
    warnings: z.array(z.string()).optional().default([]),
})
export type ExtractedSyllabus = z.infer<typeof extractedSyllabusSchema>

export const extractedCriterionSchema = z.object({
    name: z.string().min(1).max(200),
    weight_pct: nullableNumber.optional().default(null),
    points: nullableNumber.optional().default(null),
    plain_language: z.string().max(1000).nullable().optional().default(null),
    levels: z
        .array(
            z.object({
                label: z.string().max(100),
                points: nullableNumber.optional().default(null),
                descriptor: z.string().max(1000).nullable().optional().default(null),
            })
        )
        .optional()
        .default([]),
})
export type ExtractedCriterion = z.infer<typeof extractedCriterionSchema>

export const extractedRubricSchema = z.object({
    assignment_title: z.string().max(300).nullable().optional(),
    topic_options: z.array(z.string().max(300)).optional().default([]),
    citation_style: z.enum(CITATION_STYLES).nullable().optional().catch(null),
    criteria: z.array(extractedCriterionSchema).max(50),
    warnings: z.array(z.string()).optional().default([]),
})
export type ExtractedRubric = z.infer<typeof extractedRubricSchema>

export const saveAssignmentsSchema = z.object({
    course: z
        .object({
            id: z.string().uuid().optional(),
            name: z.string().min(1).max(200).optional(),
            term: z.string().max(100).nullable().optional(),
            instructor: z.string().max(200).nullable().optional(),
            level: z.enum(['high_school', 'college']).optional(),
        })
        .nullable()
        .optional(),
    intake_source: z.enum(INTAKE_SOURCES).default('manual'),
    items: z
        .array(
            z.object({
                title: z.string().min(1).max(300),
                kind: z.enum(ASSIGNMENT_KINDS),
                due_at: z.string().datetime({ offset: true }),
                points: z.number().finite().nullable().optional(),
                weight_pct: z.number().min(0).max(100).nullable().optional(),
                description: z.string().max(2000).nullable().optional(),
                buffer_hours: z.number().int().min(0).max(336).optional(),
                citation_style: z.enum(CITATION_STYLES).nullable().optional(),
            })
        )
        .min(1)
        .max(200),
})
export type SaveAssignmentsInput = z.infer<typeof saveAssignmentsSchema>

export const updateAssignmentSchema = z
    .object({
        title: z.string().min(1).max(300),
        kind: z.enum(ASSIGNMENT_KINDS),
        description: z.string().max(2000).nullable(),
        due_at: z.string().datetime({ offset: true }),
        points: z.number().finite().nullable(),
        weight_pct: z.number().min(0).max(100).nullable(),
        topic: z.string().max(300).nullable(),
        topic_locked: z.boolean(),
        citation_style: z.enum(CITATION_STYLES).nullable(),
        buffer_hours: z.number().int().min(0).max(336),
        status: z.enum(ASSIGNMENT_STATUSES),
    })
    .partial()

export const saveRubricSchema = z.object({
    criteria: z
        .array(
            z.object({
                name: z.string().min(1).max(200),
                weight_pct: z.number().min(0).max(100).nullable().optional(),
                points: z.number().finite().nullable().optional(),
                plain_language: z.string().max(1000).nullable().optional(),
                levels: z
                    .array(
                        z.object({
                            label: z.string().max(100),
                            points: z.number().finite().nullable().optional(),
                            descriptor: z.string().max(1000).nullable().optional(),
                        })
                    )
                    .optional(),
            })
        )
        .max(50),
    topic: z.string().max(300).nullable().optional(),
    citation_style: z.enum(CITATION_STYLES).nullable().optional(),
})

// -----------------------------------------------------------------------------
// Sources, Guided 4-Paragraph Outline, AI Structural Review & Section Drafting
// -----------------------------------------------------------------------------
const trimmedOrNull = (max: number) =>
    z.preprocess((v) => {
        if (v === null || v === undefined) return null
        if (typeof v === 'string') {
            const t = v.trim()
            return t === '' ? null : t
        }
        return v
    }, z.string().max(max).nullable())

export const createSourceSchema = z.object({
    title: z.string().trim().min(1).max(300),
    author: trimmedOrNull(200).optional().default(null),
    container: trimmedOrNull(200).optional().default(null),
    published_on: trimmedOrNull(60).optional().default(null),
    url: trimmedOrNull(1000).optional().default(null),
    doi: trimmedOrNull(200).optional().default(null),
    notes: trimmedOrNull(2000).optional().default(null),
    cited_in_section_ids: z.array(z.string().uuid()).max(20).optional().default([]),
})
export type CreateSourceInput = z.infer<typeof createSourceSchema>

export const updateSourceSchema = z
    .object({
        title: z.string().trim().min(1).max(300),
        author: trimmedOrNull(200),
        container: trimmedOrNull(200),
        published_on: trimmedOrNull(60),
        url: trimmedOrNull(1000),
        doi: trimmedOrNull(200),
        notes: trimmedOrNull(2000),
        cited_in_section_ids: z.array(z.string().uuid()).max(20),
    })
    .partial()

export const outlineBlockUpdateSchema = z.object({
    key: z.enum(OUTLINE_BLOCK_KEYS),
    claim: z.string().max(1500).nullable().optional(),
    student_notes: z.string().max(4000).nullable().optional(),
})

export const saveOutlineBlocksSchema = z.object({
    blocks: z.array(outlineBlockUpdateSchema).min(1).max(10),
})

export const outlineReviewBlockSchema = z.object({
    block_key: z.enum(OUTLINE_BLOCK_KEYS),
    status: z.enum(['strong', 'revise', 'missing']).catch('revise'),
    structural_feedback: z.string().max(600),
    source_feedback: z.string().max(500),
    coaching_question: z.string().max(400),
})
export type OutlineReviewBlock = z.infer<typeof outlineReviewBlockSchema>

export const outlineReviewSchema = z.object({
    overall_readiness: z.enum(['needs_work', 'getting_close', 'ready_to_draft']).catch('needs_work'),
    summary: z.string().max(600),
    thesis_alignment: z.string().max(600),
    source_coverage: z.string().max(600),
    blocks: z.array(outlineReviewBlockSchema).min(1).max(10),
})
export type OutlineReview = z.infer<typeof outlineReviewSchema>

export const carryToDraftSchema = z.object({
    outline_section_ids: z.array(z.string().uuid()).min(1).max(10),
})

export const updateDraftSectionSchema = z
    .object({
        id: z.string().uuid().optional(),
        outline_section_id: z.string().uuid().optional(),
        content: z.string().max(60_000),
        snapshot: z.boolean().optional().default(false),
    })
    .refine((d) => Boolean(d.id || d.outline_section_id), {
        message: 'Either id or outline_section_id is required',
    })

export const rubricAuditItemSchema = z.object({
    name: z.string().max(240),
    weight_label: z.string().max(60).nullable().optional().default(null),
    alignment: z.enum(['aligned', 'partial', 'gap']).catch('partial'),
    observation: z.string().max(700),
    action_needed: z.string().max(700),
    coaching_question: z.string().max(400),
})
export type RubricAuditItem = z.infer<typeof rubricAuditItemSchema>

export const rubricAuditResultSchema = z.object({
    overall_alignment: z.enum(['needs_attention', 'on_track', 'strong_alignment']).catch('needs_attention'),
    summary: z.string().max(700),
    stage_balance: z.string().max(700),
    source_alignment: z.string().max(700),
    criteria_checks: z.array(rubricAuditItemSchema).min(1).max(30),
})
export type RubricAuditResult = z.infer<typeof rubricAuditResultSchema>

export interface RcDraftAudit {
    id: string
    user_id: string
    assignment_id: string
    results: RubricAuditResult & { provider?: 'ai' | 'heuristic' }
    created_at: string
}

// -----------------------------------------------------------------------------
// Status endpoint payload
// -----------------------------------------------------------------------------
export type WeekendRiskLevel = 'clear' | 'light' | 'moderate' | 'high'

export interface RcStatusItem {
    type: 'assignment' | 'milestone'
    id: string
    assignment_id: string
    title: string
    assignment_title: string
    due_at: string
    hours_until: number
}

export interface RcStatusPayload {
    generated_at: string
    summary: string
    speech: string
    progress: {
        active_assignments: number
        milestones_total: number
        milestones_done: number
        percent: number
    }
    next_up: RcStatusItem | null
    upcoming: RcStatusItem[]
    overdue: RcStatusItem[]
    weekend_risk: {
        level: WeekendRiskLevel
        window_start: string
        window_end: string
        work_minutes_due: number
        items_due: number
        reason: string
    }
}
