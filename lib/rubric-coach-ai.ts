import OpenAI from 'openai'
import { GoogleGenerativeAI, type Part } from '@google/generative-ai'
import {
    extractedRubricSchema,
    extractedSyllabusSchema,
    type ExtractedRubric,
    type ExtractedSyllabus,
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
