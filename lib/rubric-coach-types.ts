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
