import OpenAI from 'openai'
import { GoogleGenerativeAI, type Part } from '@google/generative-ai'
import {
    OUTLINE_BLOCK_SPECS,
    OUTLINE_STAGES,
    estimatePages,
    extractedRubricSchema,
    extractedSyllabusSchema,
    outlineReviewSchema,
    rubricAuditResultSchema,
    type ExtractedRubric,
    type ExtractedSyllabus,
    type OutlineBlockKey,
    type OutlineReview,
    type OutlineReviewBlock,
    type OutlineStageKey,
    type RubricAuditItem,
    type RubricAuditResult,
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
// Guided 4-Stage Outline Structural Check (Diagnostic Only — Never Generative)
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

const OUTLINE_REVIEW_PROMPT = `You are Rubric Coach's 4-STAGE OUTLINE STRUCTURE REVIEWER.
Academic integrity rules (NON-NEGOTIABLE):
- NEVER write, rewrite, complete, or suggest sample thesis statements, topic sentences, outline bullets, or draft prose that a student could copy into their assignment.
- NEVER summarize or synthesize external sources for the student.
- The outline has 4 stages (10 blocks):
  1. opening (~1–2 pages)
  2. pros_1, pros_2, pros_3, pros_4 (Research: Pros — 4 blocks, ~3–4 pages total)
  3. cons_1, cons_2, cons_3, cons_4 (Research: Cons — 4 blocks, ~3–4 pages total)
  4. opinion_closing (~1–2 pages)
- ONLY diagnose:
  1. Structural clarity: Is each block stating a distinct, specific claim rather than a vague label or duplicate point?
  2. Thesis & balance alignment: Does Opening frame the central question cleanly, do the 4 Pros and 4 Cons cover distinct angles fairly, and does Opinion & Closing weigh them into a reasoned verdict?
  3. Source mapping: Are the 4 Pros and 4 Cons blocks backed by mapped sources from the student's logged sources?
- Phrase feedback strictly as concise diagnostic observations and Socratic coaching questions, NEVER example wording.

Respond with JSON only matching this exact schema:
{
  "overall_readiness": "needs_work" | "getting_close" | "ready_to_draft",
  "summary": string,
  "thesis_alignment": string,
  "source_coverage": string,
  "blocks": [
    {
      "block_key": "opening" | "pros_1" | "pros_2" | "pros_3" | "pros_4" | "cons_1" | "cons_2" | "cons_3" | "cons_4" | "opinion_closing",
      "status": "strong" | "revise" | "missing",
      "structural_feedback": string,
      "source_feedback": string,
      "coaching_question": string
    }
  ]
}`

function heuristicOutlineReview(input: OutlineReviewInput): OutlineReview {
    const sourceMap = new Map(input.sources.map((s) => [s.id, s]))
    const openingBlock = input.blocks.find((b) => b.key === 'opening')
    const hasOpening = Boolean(openingBlock && openingBlock.claim.trim().split(/\s+/).length >= 6)

    const blocks: OutlineReviewBlock[] = OUTLINE_BLOCK_SPECS.map((spec) => {
        const b = input.blocks.find((x) => x.key === spec.key)
        const claimWords = (b?.claim ?? '').trim().split(/\s+/).filter(Boolean).length
        const notesWords = (b?.student_notes ?? '').trim().split(/\s+/).filter(Boolean).length
        const linked = (b?.linked_source_ids ?? []).filter((id) => sourceMap.has(id))

        let status: OutlineReviewBlock['status'] = 'strong'
        let structural_feedback = 'Claim and supporting plan are clearly sketched.'
        if (claimWords === 0 && notesWords === 0) {
            status = 'missing'
            structural_feedback = 'This block is still empty—sketch your own claim and evidence plan before drafting.'
        } else if (claimWords < 5) {
            status = 'revise'
            structural_feedback = 'Your claim reads like a brief topic label rather than a full, arguable point.'
        } else if (notesWords < 4) {
            status = 'revise'
            structural_feedback = 'Add brief evidence or reasoning notes so your ~0.75–2 page drafting target has clear direction.'
        }

        let source_feedback =
            linked.length > 0
                ? `${linked.length} logged source${linked.length === 1 ? '' : 's'} mapped to this block.`
                : 'No logged source mapped here yet (optional unless citing background evidence).'
        if (spec.expectsSources && linked.length === 0) {
            if (status === 'strong') status = 'revise'
            source_feedback = 'No logged source mapped yet—link at least one supporting source from your Research Playbook.'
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
    const researchBlocks = input.blocks.filter((b) => b.key.startsWith('pros_') || b.key.startsWith('cons_'))
    const mappedResearchCount = researchBlocks.filter((b) => b.linked_source_ids.some((id) => sourceMap.has(id))).length

    const overall_readiness: OutlineReview['overall_readiness'] =
        strongCount >= 9 && mappedResearchCount === 8
            ? 'ready_to_draft'
            : missingCount >= 4 || !hasOpening
              ? 'needs_work'
              : 'getting_close'

    return {
        overall_readiness,
        summary:
            overall_readiness === 'ready_to_draft'
                ? 'Your 4-stage outline covers Opening, 4 Pros, 4 Cons, and Opinion & Closing with supporting sources mapped—ready to draft section by section.'
                : `${strongCount}/10 outline blocks are structurally ready and ${mappedResearchCount}/8 research blocks have mapped sources.`,
        thesis_alignment: hasOpening
            ? 'Verify that each Pro (1–4) and Con (1–4) tests a distinct angle of your Opening question, and that Opinion & Closing explains why one side outweighs the other.'
            : 'Write a clear guiding thesis or central research question in Opening first so all 4 Pros, 4 Cons, and your Closing verdict align around the same axis.',
        source_coverage:
            input.sources.length === 0
                ? 'No sources are logged in rc_sources yet. Log your key sources in Tab 1 (Research Playbook) and map them across your 4 Pros and 4 Cons.'
                : `${mappedResearchCount} of 8 research blocks (Pros 1–4 & Cons 1–4) currently have at least one logged source linked.`,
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

// -----------------------------------------------------------------------------
// Advisory Rubric & 4-Stage Structure Audit (Tab 4 — Never Generative)
// -----------------------------------------------------------------------------
export interface RubricAuditInput {
    assignment: {
        title: string
        topic: string | null
        description: string | null
        citation_style: string | null
    }
    criteria: {
        name: string
        plain_language: string | null
        weight_pct: number | null
        points: number | null
        levels: { label: string; points?: number | null; descriptor?: string | null }[]
    }[]
    sources: { id: string; title: string; author: string | null; notes: string | null }[]
    sections: {
        key: OutlineBlockKey
        stage: OutlineStageKey
        title: string
        claim: string
        student_notes: string
        draft_content: string
        word_count: number
        linked_source_ids: string[]
    }[]
}

const RUBRIC_AUDIT_PROMPT = `You are Rubric Coach's ADVISORY RUBRIC & STRUCTURE AUDITOR.
Academic integrity rules (NON-NEGOTIABLE):
- NEVER generate, rewrite, paraphrase into submittable prose, or provide sample essay text, sentences, thesis wording, or outline items.
- Only audit what the student has already outlined and drafted against:
  1. Their assignment rubric criteria (if provided) AND
  2. The 4-stage paper structure targets:
     - Opening (~1–2 pages, ~250–500 words)
     - Research: Pros — 4 blocks (~3–4 pages total, ~750–1000 words)
     - Research: Cons — 4 blocks (~3–4 pages total, ~750–1000 words)
     - Opinion & Closing (~1–2 pages, ~250–500 words)
- Return concise advisory observations, gaps to fix in their own words, and Socratic self-audit questions.

Respond with JSON only matching this exact schema:
{
  "overall_alignment": "needs_attention" | "on_track" | "strong_alignment",
  "summary": string,
  "stage_balance": string,
  "source_alignment": string,
  "criteria_checks": [
    {
      "name": string,
      "weight_label": string | null,
      "alignment": "aligned" | "partial" | "gap",
      "observation": string,
      "action_needed": string,
      "coaching_question": string
    }
  ]
}`

function heuristicRubricAudit(input: RubricAuditInput): RubricAuditResult {
    const sourceMap = new Map(input.sources.map((s) => [s.id, s]))
    const totalWords = input.sections.reduce((sum, s) => sum + s.word_count, 0)
    const totalPages = estimatePages(totalWords)

    const stageStats = OUTLINE_STAGES.map((st) => {
        const rows = input.sections.filter((s) => s.stage === st.key)
        const words = rows.reduce((sum, r) => sum + r.word_count, 0)
        const outlined = rows.filter((r) => r.claim.trim().length >= 15).length
        const sourced = rows.filter((r) => r.linked_source_ids.some((id) => sourceMap.has(id))).length
        return { stage: st, rows, words, pages: estimatePages(words), outlined, sourced }
    })

    const prosStat = stageStats.find((s) => s.stage.key === 'pros')!
    const consStat = stageStats.find((s) => s.stage.key === 'cons')!
    const mappedResearch = prosStat.sourced + consStat.sourced

    const stageChecks: RubricAuditItem[] = stageStats.map(({ stage, rows, words, pages, outlined, sourced }) => {
        const isResearch = stage.key === 'pros' || stage.key === 'cons'
        const fullyOutlined = outlined === rows.length
        const wordsInRange = words >= stage.minWords
        const sourcesOk = !isResearch || sourced === rows.length

        const alignment: RubricAuditItem['alignment'] =
            fullyOutlined && wordsInRange && sourcesOk
                ? 'aligned'
                : outlined > 0 || words > 0
                  ? 'partial'
                  : 'gap'

        return {
            name: `${stage.title} (${stage.pageTarget})`,
            weight_label: `~${pages} pp (${words} words)`,
            alignment,
            observation: `${outlined}/${rows.length} block(s) have a clear claim outlined; ${words} words (~${pages} pages) drafted${
                isResearch ? `; ${sourced}/${rows.length} block(s) have linked sources` : ''
            }.`,
            action_needed: !fullyOutlined
                ? `Complete clear topic claims across all ${rows.length} block(s) in ${stage.title}.`
                : !sourcesOk
                  ? `Map at least one logged source to every block in ${stage.title}.`
                  : words < stage.minWords
                    ? `Expand your draft in ${stage.title} toward ${stage.pageTarget} (${stage.minWords}–${stage.maxWords} words).`
                    : words > stage.maxWords * 1.25
                      ? `Consider tightening ${stage.title} so it stays proportional to ${stage.pageTarget}.`
                      : 'Pacing, claims, and source coverage look balanced for this stage.',
            coaching_question:
                stage.key === 'opening'
                    ? 'Does your opening frame both sides neutrally while making your central research question unmistakable?'
                    : stage.key === 'pros'
                      ? 'Does each of your 4 Pro blocks advance a distinct supporting angle backed by cited evidence?'
                      : stage.key === 'cons'
                        ? 'Have you represented the 4 strongest counterarguments fairly rather than setting up easy targets?'
                        : 'Does your closing verdict explain which evidence tipped the scale and address the strongest Con?',
        }
    })

    const criteriaChecks: RubricAuditItem[] =
        input.criteria.length > 0
            ? input.criteria.map((c) => {
                  const weight_label =
                      c.weight_pct != null ? `${c.weight_pct}%` : c.points != null ? `${c.points} pts` : null
                  const outlinedTotal = input.sections.filter((s) => s.claim.trim().length > 0).length
                  const alignment: RubricAuditItem['alignment'] =
                      totalWords >= 1500 && outlinedTotal >= 8 && mappedResearch >= 6
                          ? 'aligned'
                          : outlinedTotal >= 4 || totalWords >= 300
                            ? 'partial'
                            : 'gap'
                  return {
                      name: c.name,
                      weight_label,
                      alignment,
                      observation: c.plain_language
                          ? `Rubric expectation: ${c.plain_language}`
                          : `Checked against ${outlinedTotal}/10 outlined blocks and ${totalWords} drafted words (~${totalPages} pages).`,
                      action_needed:
                          alignment === 'aligned'
                              ? 'Verify in-text citations and transitions against the top rubric performance band before final polish.'
                              : 'Ensure your 4-stage outline and section drafts explicitly address this criterion across Opening, Pros, Cons, and Closing.',
                      coaching_question: `Where in your draft could a grader immediately point to evidence that satisfies "${c.name}"?`,
                  }
              })
            : stageChecks

    const alignedCount = criteriaChecks.filter((c) => c.alignment === 'aligned').length
    const gapCount = criteriaChecks.filter((c) => c.alignment === 'gap').length
    const overall_alignment: RubricAuditResult['overall_alignment'] =
        gapCount === 0 && alignedCount === criteriaChecks.length
            ? 'strong_alignment'
            : gapCount > criteriaChecks.length / 2
              ? 'needs_attention'
              : 'on_track'

    return {
        overall_alignment,
        summary: `Draft currently totals ${totalWords} words (~${totalPages} double-spaced pages) across your 4-stage structure, with ${mappedResearch}/8 research blocks linked to logged sources.`,
        stage_balance: stageStats
            .map((s) => `${s.stage.title.split('—')[0].trim()}: ~${s.pages} pp (${s.stage.pageTarget})`)
            .join(' · '),
        source_alignment:
            input.sources.length === 0
                ? 'No sources logged in rc_sources yet—log your sources in Research Playbook and link them to Pros (1–4) and Cons (1–4).'
                : `${input.sources.length} source(s) logged${
                      input.assignment.citation_style ? ` (${input.assignment.citation_style})` : ''
                  }; ${mappedResearch}/8 Pros & Cons blocks have at least one source mapped.`,
        criteria_checks: criteriaChecks,
    }
}

export async function runRubricAudit(
    input: RubricAuditInput
): Promise<{ audit: RubricAuditResult; provider: 'ai' | 'heuristic' }> {
    if (!genAI && !openai) {
        return { audit: heuristicRubricAudit(input), provider: 'heuristic' }
    }

    const sourceById = new Map(input.sources.map((s) => [s.id, s]))
    const payload = {
        assignment: input.assignment,
        rubric_criteria: input.criteria,
        logged_sources_count: input.sources.length,
        stages: OUTLINE_STAGES.map((st) => {
            const rows = input.sections.filter((s) => s.stage === st.key)
            const words = rows.reduce((sum, r) => sum + r.word_count, 0)
            return {
                stage: st.title,
                target_pages: st.pageTarget,
                target_words: `${st.minWords}-${st.maxWords}`,
                current_words: words,
                current_pages_est: estimatePages(words),
                blocks: rows.map((r) => ({
                    key: r.key,
                    title: r.title,
                    outline_claim: r.claim,
                    outline_notes: r.student_notes,
                    draft_words: r.word_count,
                    draft_excerpt: r.draft_content.slice(0, 1800),
                    mapped_sources: r.linked_source_ids
                        .map((id) => sourceById.get(id))
                        .filter(Boolean)
                        .map((s) => ({ title: s!.title, author: s!.author })),
                })),
            }
        }),
    }

    try {
        const raw = await callModel(RUBRIC_AUDIT_PROMPT, {
            type: 'text',
            text: JSON.stringify(payload, null, 2),
        })
        const parsed = rubricAuditResultSchema.safeParse(raw)
        if (!parsed.success) {
            return { audit: heuristicRubricAudit(input), provider: 'heuristic' }
        }
        return { audit: parsed.data, provider: 'ai' }
    } catch (err) {
        console.error('Rubric Coach advisory audit fallback:', err)
        return { audit: heuristicRubricAudit(input), provider: 'heuristic' }
    }
}
