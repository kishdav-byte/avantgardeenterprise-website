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

// -----------------------------------------------------------------------------
// Guided 4-Paragraph Outline Block Definitions (Prompts Only — Never Generative)
// -----------------------------------------------------------------------------
export const OUTLINE_BLOCK_KEYS = [
    'paragraph_1_thesis',
    'paragraph_2_core_argument',
    'paragraph_3_counterpoint_or_pillar',
    'paragraph_4_conclusion',
] as const
export type OutlineBlockKey = (typeof OUTLINE_BLOCK_KEYS)[number]

export interface OutlineBlockSpec {
    key: OutlineBlockKey
    position: number
    shortTag: string
    title: string
    claimLabel: string
    claimPlaceholder: string
    notesLabel: string
    notesPlaceholder: string
    expectsSources: boolean
    prompts: string[]
}

export const OUTLINE_BLOCK_SPECS: readonly OutlineBlockSpec[] = [
    {
        key: 'paragraph_1_thesis',
        position: 0,
        shortTag: 'P1',
        title: 'Paragraph 1 · Introduction & Thesis',
        claimLabel: 'Your Working Thesis Statement',
        claimPlaceholder: 'Write your single, arguable thesis in your own words…',
        notesLabel: 'Opening Context & Roadmap Notes',
        notesPlaceholder: 'What debate or tension opens the paper, and how will you preview your pillars?',
        expectsSources: false,
        prompts: [
            'What specific question, tension, or debate from your external research notebook frames this topic?',
            'State your single, arguable thesis—could a reasonable reader disagree with it?',
            'Does your thesis directly answer every requirement of the prompt and rubric?',
        ],
    },
    {
        key: 'paragraph_2_core_argument',
        position: 1,
        shortTag: 'P2',
        title: 'Paragraph 2 · Core Argument & Primary Evidence',
        claimLabel: 'Core Topic Claim (Pillar 1)',
        claimPlaceholder: 'State the primary sub-claim that proves your thesis…',
        notesLabel: 'Evidence & Analysis Plan',
        notesPlaceholder: 'Note the specific evidence/page from your linked source(s) and how you will explain why it proves your claim…',
        expectsSources: true,
        prompts: [
            'What is the strongest sub-claim that directly proves your Paragraph 1 thesis?',
            'Which logged source anchors this claim, and what specific detail, quote, or data point will you cite?',
            'How will you analyze that evidence in your own words instead of letting a quote stand alone?',
        ],
    },
    {
        key: 'paragraph_3_counterpoint_or_pillar',
        position: 2,
        shortTag: 'P3',
        title: 'Paragraph 3 · Counterpoint or Second Pillar',
        claimLabel: 'Counterpoint / Second Pillar Claim',
        claimPlaceholder: 'State the strongest opposing angle + your rebuttal, or your distinct second pillar…',
        notesLabel: 'Nuance, Rebuttal, or Synthesis Plan',
        notesPlaceholder: 'Where do your sources disagree or add a second dimension, and how does this advance (not repeat) Paragraph 2?',
        expectsSources: true,
        prompts: [
            'Where did your research notebook reveal disagreement, tension, or a distinct second angle?',
            'If addressing a counterpoint: what is the strongest objection to your thesis, and what evidence answers or qualifies it?',
            'If building a second pillar: how does this claim advance—rather than repeat—Paragraph 2?',
        ],
    },
    {
        key: 'paragraph_4_conclusion',
        position: 3,
        shortTag: 'P4',
        title: 'Paragraph 4 · Synthesis & Conclusion',
        claimLabel: 'Synthesis Takeaway ("So What?")',
        claimPlaceholder: 'State what Paragraphs 2 and 3 prove together without repeating Paragraph 1 verbatim…',
        notesLabel: 'Broader Implications & Rubric Check',
        notesPlaceholder: 'What broader implication, limitation, or takeaway should the reader leave with?',
        expectsSources: false,
        prompts: [
            'Taken together, how do Paragraphs 2 and 3 deepen your thesis without copying Paragraph 1 word-for-word?',
            'What broader implication, limitation, or real-world consequence answers "so what?" for your reader?',
            'Scan your rubric criteria: is every graded requirement accounted for across these four blocks?',
        ],
    },
] as const

export function getOutlineBlockSpec(key: string): OutlineBlockSpec | undefined {
    return OUTLINE_BLOCK_SPECS.find((s) => s.key === key)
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
    blocks: z.array(outlineBlockUpdateSchema).min(1).max(4),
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
    blocks: z.array(outlineReviewBlockSchema).min(1).max(4),
})
export type OutlineReview = z.infer<typeof outlineReviewSchema>

export const carryToDraftSchema = z.object({
    outline_section_ids: z.array(z.string().uuid()).min(1).max(4),
})

export const updateDraftSectionSchema = z.object({
    id: z.string().uuid(),
    content: z.string().max(60_000),
    snapshot: z.boolean().optional().default(false),
})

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
