-- =============================================================================
-- Rubric Coach — Database Setup
-- Run in the Supabase SQL editor. Idempotent (safe to re-run).
-- Every table carries user_id and is isolated with Row-Level Security.
-- =============================================================================

-- 0. Profiles (timezone + default buffer)
CREATE TABLE IF NOT EXISTS public.rc_profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users ON DELETE CASCADE,
  timezone text NOT NULL DEFAULT 'America/New_York',
  default_buffer_hours integer NOT NULL DEFAULT 72 CHECK (default_buffer_hours BETWEEN 0 AND 336),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 1. Courses
CREATE TABLE IF NOT EXISTS public.rc_courses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  name text NOT NULL,
  term text,
  instructor text,
  level text NOT NULL DEFAULT 'college' CHECK (level IN ('high_school', 'college')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Assignments
CREATE TABLE IF NOT EXISTS public.rc_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  course_id uuid REFERENCES public.rc_courses ON DELETE SET NULL,
  title text NOT NULL,
  kind text NOT NULL DEFAULT 'paper'
    CHECK (kind IN ('paper', 'quiz', 'exam', 'project', 'homework', 'other')),
  description text,
  due_at timestamptz NOT NULL,
  points numeric,
  weight_pct numeric CHECK (weight_pct IS NULL OR (weight_pct >= 0 AND weight_pct <= 100)),
  topic text,
  topic_locked boolean NOT NULL DEFAULT false,
  citation_style text CHECK (citation_style IS NULL OR citation_style IN ('MLA', 'APA', 'Chicago')),
  buffer_hours integer NOT NULL DEFAULT 72 CHECK (buffer_hours BETWEEN 0 AND 336),
  target_at timestamptz NOT NULL, -- due_at - buffer_hours, maintained by the API (timestamptz math is not IMMUTABLE)
  status text NOT NULL DEFAULT 'not_started'
    CHECK (status IN ('not_started', 'in_progress', 'submitted', 'graded')),
  intake_source text NOT NULL DEFAULT 'manual'
    CHECK (intake_source IN ('photo', 'document', 'paste', 'manual')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rc_assignments_user_due_idx ON public.rc_assignments (user_id, due_at);

-- 3. Rubric criteria
CREATE TABLE IF NOT EXISTS public.rc_rubric_criteria (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  assignment_id uuid NOT NULL REFERENCES public.rc_assignments ON DELETE CASCADE,
  name text NOT NULL,
  weight_pct numeric,
  points numeric,
  plain_language text,
  levels jsonb NOT NULL DEFAULT '[]'::jsonb, -- [{label, points?, descriptor}]
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rc_rubric_criteria_assignment_idx ON public.rc_rubric_criteria (assignment_id, position);

-- 4. Milestones (reverse-scheduled)
CREATE TABLE IF NOT EXISTS public.rc_milestones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  assignment_id uuid NOT NULL REFERENCES public.rc_assignments ON DELETE CASCADE,
  phase text NOT NULL
    CHECK (phase IN ('rubric_lock', 'research', 'outline', 'drafting', 'self_audit', 'study', 'submit')),
  title text NOT NULL,
  due_at timestamptz NOT NULL,
  est_minutes integer NOT NULL DEFAULT 60,
  completed_at timestamptz,
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rc_milestones_user_due_idx ON public.rc_milestones (user_id, due_at);
CREATE INDEX IF NOT EXISTS rc_milestones_assignment_idx ON public.rc_milestones (assignment_id, position);

-- 5. Outline sections (Phase 2 UI)
CREATE TABLE IF NOT EXISTS public.rc_outline_sections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  assignment_id uuid NOT NULL REFERENCES public.rc_assignments ON DELETE CASCADE,
  label text NOT NULL,
  position integer NOT NULL DEFAULT 0,
  guiding_questions jsonb NOT NULL DEFAULT '[]'::jsonb,
  student_notes text,
  claim text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rc_outline_sections_assignment_idx ON public.rc_outline_sections (assignment_id, position);

-- 6. Draft sections + version snapshots (Phase 2 UI)
CREATE TABLE IF NOT EXISTS public.rc_draft_sections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  assignment_id uuid NOT NULL REFERENCES public.rc_assignments ON DELETE CASCADE,
  outline_section_id uuid REFERENCES public.rc_outline_sections ON DELETE SET NULL,
  label text NOT NULL,
  position integer NOT NULL DEFAULT 0,
  content text NOT NULL DEFAULT '',
  word_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rc_draft_sections_assignment_idx ON public.rc_draft_sections (assignment_id, position);

CREATE TABLE IF NOT EXISTS public.rc_draft_section_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  draft_section_id uuid NOT NULL REFERENCES public.rc_draft_sections ON DELETE CASCADE,
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 7. Sources (Phase 2 UI)
CREATE TABLE IF NOT EXISTS public.rc_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  assignment_id uuid NOT NULL REFERENCES public.rc_assignments ON DELETE CASCADE,
  author text,
  title text NOT NULL,
  container text,
  published_on text,
  url text,
  doi text,
  notes text,
  cited_in_section_ids uuid[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rc_sources_assignment_idx ON public.rc_sources (assignment_id, created_at);

-- 8. Draft audits (Phase 2 UI)
CREATE TABLE IF NOT EXISTS public.rc_draft_audits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  assignment_id uuid NOT NULL REFERENCES public.rc_assignments ON DELETE CASCADE,
  results jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 9. Calendar / status tokens (only SHA-256 hash stored)
CREATE TABLE IF NOT EXISTS public.rc_calendar_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);

-- 10. Usage log (rate limiting AI extraction)
CREATE TABLE IF NOT EXISTS public.rc_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users ON DELETE CASCADE,
  action text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rc_usage_user_created_idx ON public.rc_usage (user_id, created_at);

-- =============================================================================
-- Row-Level Security: owner-only access on every table
-- (Plain statements, no DO blocks, so the Supabase SQL editor runs them reliably.)
-- =============================================================================

-- rc_profiles
ALTER TABLE public.rc_profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "rc_profiles_owner_select" ON public.rc_profiles;
DROP POLICY IF EXISTS "rc_profiles_owner_insert" ON public.rc_profiles;
DROP POLICY IF EXISTS "rc_profiles_owner_update" ON public.rc_profiles;
DROP POLICY IF EXISTS "rc_profiles_owner_delete" ON public.rc_profiles;
CREATE POLICY "rc_profiles_owner_select" ON public.rc_profiles FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "rc_profiles_owner_insert" ON public.rc_profiles FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "rc_profiles_owner_update" ON public.rc_profiles FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "rc_profiles_owner_delete" ON public.rc_profiles FOR DELETE USING (auth.uid() = user_id);

-- rc_courses
ALTER TABLE public.rc_courses ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "rc_courses_owner_select" ON public.rc_courses;
DROP POLICY IF EXISTS "rc_courses_owner_insert" ON public.rc_courses;
DROP POLICY IF EXISTS "rc_courses_owner_update" ON public.rc_courses;
DROP POLICY IF EXISTS "rc_courses_owner_delete" ON public.rc_courses;
CREATE POLICY "rc_courses_owner_select" ON public.rc_courses FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "rc_courses_owner_insert" ON public.rc_courses FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "rc_courses_owner_update" ON public.rc_courses FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "rc_courses_owner_delete" ON public.rc_courses FOR DELETE USING (auth.uid() = user_id);

-- rc_assignments
ALTER TABLE public.rc_assignments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "rc_assignments_owner_select" ON public.rc_assignments;
DROP POLICY IF EXISTS "rc_assignments_owner_insert" ON public.rc_assignments;
DROP POLICY IF EXISTS "rc_assignments_owner_update" ON public.rc_assignments;
DROP POLICY IF EXISTS "rc_assignments_owner_delete" ON public.rc_assignments;
CREATE POLICY "rc_assignments_owner_select" ON public.rc_assignments FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "rc_assignments_owner_insert" ON public.rc_assignments FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "rc_assignments_owner_update" ON public.rc_assignments FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "rc_assignments_owner_delete" ON public.rc_assignments FOR DELETE USING (auth.uid() = user_id);

-- rc_rubric_criteria
ALTER TABLE public.rc_rubric_criteria ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "rc_rubric_criteria_owner_select" ON public.rc_rubric_criteria;
DROP POLICY IF EXISTS "rc_rubric_criteria_owner_insert" ON public.rc_rubric_criteria;
DROP POLICY IF EXISTS "rc_rubric_criteria_owner_update" ON public.rc_rubric_criteria;
DROP POLICY IF EXISTS "rc_rubric_criteria_owner_delete" ON public.rc_rubric_criteria;
CREATE POLICY "rc_rubric_criteria_owner_select" ON public.rc_rubric_criteria FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "rc_rubric_criteria_owner_insert" ON public.rc_rubric_criteria FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "rc_rubric_criteria_owner_update" ON public.rc_rubric_criteria FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "rc_rubric_criteria_owner_delete" ON public.rc_rubric_criteria FOR DELETE USING (auth.uid() = user_id);

-- rc_milestones
ALTER TABLE public.rc_milestones ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "rc_milestones_owner_select" ON public.rc_milestones;
DROP POLICY IF EXISTS "rc_milestones_owner_insert" ON public.rc_milestones;
DROP POLICY IF EXISTS "rc_milestones_owner_update" ON public.rc_milestones;
DROP POLICY IF EXISTS "rc_milestones_owner_delete" ON public.rc_milestones;
CREATE POLICY "rc_milestones_owner_select" ON public.rc_milestones FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "rc_milestones_owner_insert" ON public.rc_milestones FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "rc_milestones_owner_update" ON public.rc_milestones FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "rc_milestones_owner_delete" ON public.rc_milestones FOR DELETE USING (auth.uid() = user_id);

-- rc_outline_sections
ALTER TABLE public.rc_outline_sections ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "rc_outline_sections_owner_select" ON public.rc_outline_sections;
DROP POLICY IF EXISTS "rc_outline_sections_owner_insert" ON public.rc_outline_sections;
DROP POLICY IF EXISTS "rc_outline_sections_owner_update" ON public.rc_outline_sections;
DROP POLICY IF EXISTS "rc_outline_sections_owner_delete" ON public.rc_outline_sections;
CREATE POLICY "rc_outline_sections_owner_select" ON public.rc_outline_sections FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "rc_outline_sections_owner_insert" ON public.rc_outline_sections FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "rc_outline_sections_owner_update" ON public.rc_outline_sections FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "rc_outline_sections_owner_delete" ON public.rc_outline_sections FOR DELETE USING (auth.uid() = user_id);

-- rc_draft_sections
ALTER TABLE public.rc_draft_sections ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "rc_draft_sections_owner_select" ON public.rc_draft_sections;
DROP POLICY IF EXISTS "rc_draft_sections_owner_insert" ON public.rc_draft_sections;
DROP POLICY IF EXISTS "rc_draft_sections_owner_update" ON public.rc_draft_sections;
DROP POLICY IF EXISTS "rc_draft_sections_owner_delete" ON public.rc_draft_sections;
CREATE POLICY "rc_draft_sections_owner_select" ON public.rc_draft_sections FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "rc_draft_sections_owner_insert" ON public.rc_draft_sections FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "rc_draft_sections_owner_update" ON public.rc_draft_sections FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "rc_draft_sections_owner_delete" ON public.rc_draft_sections FOR DELETE USING (auth.uid() = user_id);

-- rc_draft_section_versions
ALTER TABLE public.rc_draft_section_versions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "rc_draft_section_versions_owner_select" ON public.rc_draft_section_versions;
DROP POLICY IF EXISTS "rc_draft_section_versions_owner_insert" ON public.rc_draft_section_versions;
DROP POLICY IF EXISTS "rc_draft_section_versions_owner_update" ON public.rc_draft_section_versions;
DROP POLICY IF EXISTS "rc_draft_section_versions_owner_delete" ON public.rc_draft_section_versions;
CREATE POLICY "rc_draft_section_versions_owner_select" ON public.rc_draft_section_versions FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "rc_draft_section_versions_owner_insert" ON public.rc_draft_section_versions FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "rc_draft_section_versions_owner_update" ON public.rc_draft_section_versions FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "rc_draft_section_versions_owner_delete" ON public.rc_draft_section_versions FOR DELETE USING (auth.uid() = user_id);

-- rc_sources
ALTER TABLE public.rc_sources ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "rc_sources_owner_select" ON public.rc_sources;
DROP POLICY IF EXISTS "rc_sources_owner_insert" ON public.rc_sources;
DROP POLICY IF EXISTS "rc_sources_owner_update" ON public.rc_sources;
DROP POLICY IF EXISTS "rc_sources_owner_delete" ON public.rc_sources;
CREATE POLICY "rc_sources_owner_select" ON public.rc_sources FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "rc_sources_owner_insert" ON public.rc_sources FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "rc_sources_owner_update" ON public.rc_sources FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "rc_sources_owner_delete" ON public.rc_sources FOR DELETE USING (auth.uid() = user_id);

-- rc_draft_audits
ALTER TABLE public.rc_draft_audits ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "rc_draft_audits_owner_select" ON public.rc_draft_audits;
DROP POLICY IF EXISTS "rc_draft_audits_owner_insert" ON public.rc_draft_audits;
DROP POLICY IF EXISTS "rc_draft_audits_owner_update" ON public.rc_draft_audits;
DROP POLICY IF EXISTS "rc_draft_audits_owner_delete" ON public.rc_draft_audits;
CREATE POLICY "rc_draft_audits_owner_select" ON public.rc_draft_audits FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "rc_draft_audits_owner_insert" ON public.rc_draft_audits FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "rc_draft_audits_owner_update" ON public.rc_draft_audits FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "rc_draft_audits_owner_delete" ON public.rc_draft_audits FOR DELETE USING (auth.uid() = user_id);

-- rc_calendar_tokens
ALTER TABLE public.rc_calendar_tokens ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "rc_calendar_tokens_owner_select" ON public.rc_calendar_tokens;
DROP POLICY IF EXISTS "rc_calendar_tokens_owner_insert" ON public.rc_calendar_tokens;
DROP POLICY IF EXISTS "rc_calendar_tokens_owner_update" ON public.rc_calendar_tokens;
DROP POLICY IF EXISTS "rc_calendar_tokens_owner_delete" ON public.rc_calendar_tokens;
CREATE POLICY "rc_calendar_tokens_owner_select" ON public.rc_calendar_tokens FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "rc_calendar_tokens_owner_insert" ON public.rc_calendar_tokens FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "rc_calendar_tokens_owner_update" ON public.rc_calendar_tokens FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "rc_calendar_tokens_owner_delete" ON public.rc_calendar_tokens FOR DELETE USING (auth.uid() = user_id);

-- rc_usage
ALTER TABLE public.rc_usage ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "rc_usage_owner_select" ON public.rc_usage;
DROP POLICY IF EXISTS "rc_usage_owner_insert" ON public.rc_usage;
DROP POLICY IF EXISTS "rc_usage_owner_update" ON public.rc_usage;
DROP POLICY IF EXISTS "rc_usage_owner_delete" ON public.rc_usage;
CREATE POLICY "rc_usage_owner_select" ON public.rc_usage FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "rc_usage_owner_insert" ON public.rc_usage FOR INSERT WITH CHECK (auth.uid() = user_id);

-- updated_at triggers
CREATE OR REPLACE FUNCTION public.rc_touch_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS rc_profiles_touch ON public.rc_profiles;
CREATE TRIGGER rc_profiles_touch BEFORE UPDATE ON public.rc_profiles FOR EACH ROW EXECUTE FUNCTION public.rc_touch_updated_at();
DROP TRIGGER IF EXISTS rc_assignments_touch ON public.rc_assignments;
CREATE TRIGGER rc_assignments_touch BEFORE UPDATE ON public.rc_assignments FOR EACH ROW EXECUTE FUNCTION public.rc_touch_updated_at();
DROP TRIGGER IF EXISTS rc_outline_sections_touch ON public.rc_outline_sections;
CREATE TRIGGER rc_outline_sections_touch BEFORE UPDATE ON public.rc_outline_sections FOR EACH ROW EXECUTE FUNCTION public.rc_touch_updated_at();
DROP TRIGGER IF EXISTS rc_draft_sections_touch ON public.rc_draft_sections;
CREATE TRIGGER rc_draft_sections_touch BEFORE UPDATE ON public.rc_draft_sections FOR EACH ROW EXECUTE FUNCTION public.rc_touch_updated_at();
