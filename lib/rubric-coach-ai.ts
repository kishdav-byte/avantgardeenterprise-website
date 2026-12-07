import OpenAI from 'openai'
import { GoogleGenerativeAI, type Part } from '@google/generative-ai'
import {
    OUTLINE_BLOCK_SPECS,
    extractedRubricSchema,
    extractedSyllabusSchema,
    outlineReviewSchema,
    type ExtractedRubric,
    type ExtractedSyllabus,
    type OutlineBlockKey,
    type OutlineReview,
    type OutlineReviewBlock,
} from '@/lib/rubric-coach-types'

// -----------------------------------------------------------------------------
// Provider detection (same pattern as space-planner)
// -----------------------------------------------------------------------------
const isGeminiAvailable = Boolean(
    process.env.GEMINI_API_KEY &&
    process.env.GEMINI_API_KEY.trim() !== '' &&
    !process.env.GEMINI_API_KEY.includes('PLACEHOLDER')
)

const isOpenAIAvailable = Boolean(
    process.env.OPENAI_API_KEY &&
    process.env.OPENAI_API_KEY.startsWith('sk-') &&
    !process.env.OPENAI_API_KEY.includes('PLACEHOLDER')
)

const openai = isOpenAIAvailable ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY }) : null
const genAI = isGeminiAvailable ? new GoogleGenerativeAI(process.env.GEMINI_API_KEY!) : null

const GEMINI_MODEL = process.env.RUBRIC_COACH_GEMINI_MODEL || 'gemini-2.5-flash'
const OPENAI_MODEL = process.env.RUBRIC_COACH_OPENAI_MODEL || 'gpt-4o'

export function aiProviderStatus() {
    return { gemini: isGeminiAvailable, openai: isOpenAIAvailable }
}

// -----------------------------------------------------------------------------
// Academic-integrity guardrail (applies to every Rubric Coach model call)
// -----------------------------------------------------------------------------
const INTEGRITY_RULES = `You are Rubric Coach's document EXTRACTION engine.
Academic integrity rules (non-negotiable):
- You only extract and restructure information that is present in the provided document.
- Never write essay text, thesis statements, paragraphs, sample answers, or any prose a student could submit.
- "plain_language" fields are short (max 2 sentences) restatements of what the grader expects, phrased as expectations ("Your paper should..."), never as example content.
- If information is missing or illegible, leave it null and add a short note to "warnings".
Respond with JSON only, matching the schema exactly.`

function syllabusPrompt(todayIso: string, timezone: string) {
    return `${INTEGRITY_RULES}

TASK: Extract every graded or scheduled item from this course syllabus/schedule.
Today is ${todayIso} (student timezone ${timezone}). Resolve relative or partial dates (e.g. "Week 3 Friday", "Oct 4") to full ISO 8601 dates using the term context; if the year is missing, choose the next occurrence on or after the term start. If a time is given, return a full datetime with offset; otherwise return a date (YYYY-MM-DD).

kind must be one of: paper, quiz, exam, project, homework, other. Essays, reports, and research papers are "paper".

JSON schema:
{
  "course": { "name": string|null, "term": string|null, "instructor": string|null } | null,
  "items": [ { "title": string, "kind": string, "due_date": string, "points": number|null, "weight_pct": number|null, "description": string|null } ],
  "warnings": string[]
}`
}

function rubricPrompt() {
    return `${INTEGRITY_RULES}

TASK: Extract the grading rubric and assignment prompt details.
- Each criterion: name, weight_pct (percent of total, if derivable), points (max points, if given), plain_language (what the grader expects in student-friendly terms), and levels (performance bands with label, points, descriptor copied/condensed from the rubric).
- topic_options: topics or prompts the student may choose from, verbatim titles only.
- citation_style: "MLA", "APA", or "Chicago" if stated, else null.

JSON schema:
{
  "assignment_title": string|null,
  "topic_options": string[],
  "citation_style": "MLA"|"APA"|"Chicago"|null,
  "criteria": [ { "name": string, "weight_pct": number|null, "points": number|null, "plain_language": string|null, "levels": [ { "label": string, "points": number|null, "descriptor": string|null } ] } ],
  "warnings": string[]
}`
}

// -----------------------------------------------------------------------------
// Input normalization
// -----------------------------------------------------------------------------
export type IntakeInput =
    | { type: 'text'; text: string }
    | { type: 'binary'; mimeType: string; base64: string }

function parseJsonLoose(raw: string): unknown {
    const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '')
    return JSON.parse(cleaned)
}

async function callModel(prompt: string, input: IntakeInput): Promise<unknown> {
    const isPdf = input.type === 'binary' && input.mimeType === 'application/pdf'

    if (genAI) {
        const model = genAI.getGenerativeModel({
            model: GEMINI_MODEL,
            generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
        })
        const parts: Part[] = [{ text: prompt }]
        if (input.type === 'text') parts.push({ text: `DOCUMENT:\n${input.text}` })
        else parts.push({ inlineData: { mimeType: input.mimeType, data: input.base64 } })
        const result = await model.generateContent(parts)
        return parseJsonLoose(result.response.text())
    }

    if (openai) {
        if (isPdf) throw new Error('PDF extraction requires GEMINI_API_KEY. Paste the text instead or upload a photo.')
        const userContent: OpenAI.Chat.Completions.ChatCompletionContentPart[] =
            input.type === 'text'
                ? [{ type: 'text', text: `DOCUMENT:\n${input.text}` }]
                : [
                      { type: 'text', text: 'DOCUMENT IMAGE:' },
                      { type: 'image_url', image_url: { url: `data:${input.mimeType};base64,${input.base64}` } },
                  ]
        const completion = await openai.chat.completions.create({
            model: OPENAI_MODEL,
            temperature: 0.1,
            response_format: { type: 'json_object' },
            messages: [
                { role: 'system', content: prompt },
                { role: 'user', content: userContent },
            ],
        })
        return parseJsonLoose(completion.choices[0]?.message?.content ?? '{}')
    }

    throw new Error('No AI provider configured. Set GEMINI_API_KEY or OPENAI_API_KEY, or enter items manually.')
}

export async function extractSyllabus(
    input: IntakeInput,
    opts: { today: string; timezone: string }
): Promise<ExtractedSyllabus> {
    const raw = await callModel(syllabusPrompt(opts.today, opts.timezone), input)
    const parsed = extractedSyllabusSchema.safeParse(raw)
    if (!parsed.success) throw new Error('Could not read a schedule from that document. Try a clearer photo or paste the text.')
    return parsed.data
}

export async function extractRubric(input: IntakeInput): Promise<ExtractedRubric> {
    const raw = await callModel(rubricPrompt(), input)
    const parsed = extractedRubricSchema.safeParse(raw)
    if (!parsed.success) throw new Error('Could not read a rubric from that document. Try a clearer photo or paste the text.')
    return parsed.data
}

// -----------------------------------------------------------------------------
// Guided 4-Paragraph Outline Structural Check (Diagnostic Only — Never Generative)
// -----------------------------------------------------------------------------
export interface OutlineReviewInput {
    assignment: {
        title: string
        topic: string | null
        description: string | null
        citation_style: string | null
    }
    criteria: { name: string; plain_language: string | null; weight_pct: number | null; points: number | null }[]
    sources: { id: string; title: string; author: string | null; notes: string | null }[]
    blocks: {
        key: OutlineBlockKey
        title: string
        claim: string
        student_notes: string
        linked_source_ids: string[]
    }[]
}

const OUTLINE_REVIEW_PROMPT = `You are Rubric Coach's OUTLINE STRUCTURE REVIEWER.
Academic integrity rules (NON-NEGOTIABLE):
- NEVER write, rewrite, complete, or suggest sample thesis statements, topic sentences, outline bullets, or draft prose that a student could copy into their assignment.
- NEVER summarize or synthesize external sources for the student.
- ONLY diagnose:
  1. Structural clarity: Is each block's claim specific and arguable (rather than blank or a vague topic label), and do the 4 paragraphs progress logically?
  2. Thesis alignment: Do Paragraphs 2, 3, and 4 directly support, test/counter, and synthesize the Paragraph 1 thesis (and match the assignment topic/rubric criteria)?
  3. Source mapping: Are claims—especially body arguments in paragraph_2_core_argument and paragraph_3_counterpoint_or_pillar—backed by mapped sources from the student's logged sources?
- Phrase feedback as concise diagnostic observations ("Your Paragraph 2 claim names a topic rather than an arguable reason...") and Socratic coaching questions ("What specific evidence from your linked source proves why..."), NEVER example wording.

Respond with JSON only matching this exact schema:
{
  "overall_readiness": "needs_work" | "getting_close" | "ready_to_draft",
  "summary": string,
  "thesis_alignment": string,
  "source_coverage": string,
  "blocks": [
    {
      "block_key": "paragraph_1_thesis" | "paragraph_2_core_argument" | "paragraph_3_counterpoint_or_pillar" | "paragraph_4_conclusion",
      "status": "strong" | "revise" | "missing",
      "structural_feedback": string,
      "source_feedback": string,
      "coaching_question": string
    }
  ]
}`

function heuristicOutlineReview(input: OutlineReviewInput): OutlineReview {
    const sourceMap = new Map(input.sources.map((s) => [s.id, s]))
    const thesisBlock = input.blocks.find((b) => b.key === 'paragraph_1_thesis')
    const hasThesis = Boolean(thesisBlock && thesisBlock.claim.trim().split(/\s+/).length >= 6)

    const blocks: OutlineReviewBlock[] = OUTLINE_BLOCK_SPECS.map((spec) => {
        const b = input.blocks.find((x) => x.key === spec.key)
        const claimWords = (b?.claim ?? '').trim().split(/\s+/).filter(Boolean).length
        const notesWords = (b?.student_notes ?? '').trim().split(/\s+/).filter(Boolean).length
        const linked = (b?.linked_source_ids ?? []).filter((id) => sourceMap.has(id))

        let status: OutlineReviewBlock['status'] = 'strong'
        let structural_feedback = 'Claim and supporting plan are clearly sketched.'
        if (claimWords === 0 && notesWords === 0) {
            status = 'missing'
            structural_feedback = 'This block is still empty—add your own claim and supporting plan before drafting.'
        } else if (claimWords < 6) {
            status = 'revise'
            structural_feedback = 'Your claim looks like a short label rather than a full, arguable sentence.'
        } else if (notesWords < 5) {
            status = 'revise'
            structural_feedback = 'Add brief reasoning or evidence notes so you have a clear plan when drafting.'
        }

        let source_feedback =
            linked.length > 0
                ? `${linked.length} logged source${linked.length === 1 ? '' : 's'} mapped to this block.`
                : 'No logged source mapped yet (optional here unless you introduce new evidence).'
        if (spec.expectsSources && linked.length === 0) {
            if (status === 'strong') status = 'revise'
            source_feedback = 'No logged source is mapped to this body claim yet—link at least one supporting source.'
        }

        return {
            block_key: spec.key,
            status,
            structural_feedback,
            source_feedback,
            coaching_question: spec.prompts[0],
        }
    })

    const strongCount = blocks.filter((b) => b.status === 'strong').length
    const missingCount = blocks.filter((b) => b.status === 'missing').length
    const bodyMapped = input.blocks
        .filter((b) => b.key === 'paragraph_2_core_argument' || b.key === 'paragraph_3_counterpoint_or_pillar')
        .every((b) => b.linked_source_ids.some((id) => sourceMap.has(id)))

    const overall_readiness: OutlineReview['overall_readiness'] =
        strongCount === 4 && bodyMapped ? 'ready_to_draft' : missingCount >= 2 || !hasThesis ? 'needs_work' : 'getting_close'

    return {
        overall_readiness,
        summary:
            overall_readiness === 'ready_to_draft'
                ? 'All four outline blocks state clear claims and map supporting sources—ready to carry into section drafting.'
                : `${strongCount}/4 blocks are structurally ready. Tighten any short or missing claims and map sources to body paragraphs before drafting.`,
        thesis_alignment: hasThesis
            ? 'Check that Paragraphs 2 and 3 each test or prove a distinct part of your Paragraph 1 thesis rather than repeating the same point.'
            : 'Write a complete, arguable thesis in Paragraph 1 first so Paragraphs 2–4 have a clear anchor to align against.',
        source_coverage:
            input.sources.length === 0
                ? 'No sources are logged in rc_sources yet. Log your key sources in the Research Playbook and link them to Paragraphs 2 and 3.'
                : bodyMapped
                  ? 'Both body paragraphs (Paragraphs 2 and 3) have logged sources mapped to support their claims.'
                  : 'At least one body argument (Paragraph 2 or 3) still lacks a linked source from your source log.',
        blocks,
    }
}

export async function reviewOutline(
    input: OutlineReviewInput
): Promise<{ review: OutlineReview; provider: 'ai' | 'heuristic' }> {
    if (!genAI && !openai) {
        return { review: heuristicOutlineReview(input), provider: 'heuristic' }
    }

    const sourceById = new Map(input.sources.map((s) => [s.id, s]))
    const payload = {
        assignment: input.assignment,
        rubric_criteria: input.criteria,
        total_logged_sources: input.sources.length,
        outline_blocks: input.blocks.map((b) => ({
            block_key: b.key,
            block_title: b.title,
            student_claim: b.claim,
            student_notes: b.student_notes,
            mapped_sources: b.linked_source_ids
                .map((id) => sourceById.get(id))
                .filter(Boolean)
                .map((s) => ({ title: s!.title, author: s!.author, student_source_note: s!.notes })),
        })),
    }

    try {
        const raw = await callModel(OUTLINE_REVIEW_PROMPT, {
            type: 'text',
            text: JSON.stringify(payload, null, 2),
        })
        const parsed = outlineReviewSchema.safeParse(raw)
        if (!parsed.success) {
            return { review: heuristicOutlineReview(input), provider: 'heuristic' }
        }
        // Guarantee all 4 canonical blocks are present in canonical order
        const fallback = heuristicOutlineReview(input)
        const byKey = new Map(parsed.data.blocks.map((b) => [b.block_key, b]))
        const normalizedBlocks = OUTLINE_BLOCK_SPECS.map((spec, idx) => byKey.get(spec.key) ?? fallback.blocks[idx])
        return {
            review: { ...parsed.data, blocks: normalizedBlocks },
            provider: 'ai',
        }
    } catch (err) {
        console.error('Rubric Coach outline review fallback:', err)
        return { review: heuristicOutlineReview(input), provider: 'heuristic' }
    }
}
