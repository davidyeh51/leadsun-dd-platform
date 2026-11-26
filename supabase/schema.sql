-- ============================================================================
-- 進金生能源 6692｜複合光伏專案移交盡職調查・決策暨行動方案追蹤平台
-- 首發案件：台南七股 20MW 室內型漁電共生統包合約 (麗升能源 12400050)
-- Supabase PostgreSQL Schema & Row Level Security (RLS)
-- 資安鐵律：前端僅使用公開 Publishable Key，金鑰以 Salted SHA-256 雜湊儲存於後端，
--          每 60 天強制輪替一次，並由 Edge Function (leadsun-dd-admin) 簽發受限 RLS 憑證。
-- ============================================================================

-- 1. 60 天強制輪替存取金鑰表 (僅限 Edge Function service_role 存取)
CREATE TABLE IF NOT EXISTS public.ls_dd_access_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL,
  key_hint text NOT NULL,
  key_salt text NOT NULL,
  key_hash text NOT NULL,
  scope text NOT NULL DEFAULT 'member'
    CHECK (scope = ANY (ARRAY['owner'::text, 'admin'::text, 'member'::text, 'viewer'::text])),
  department text NOT NULL DEFAULT '複合光伏事業部',
  can_export boolean NOT NULL DEFAULT true,
  can_edit boolean NOT NULL DEFAULT true,
  can_approve boolean NOT NULL DEFAULT false,
  enabled boolean NOT NULL DEFAULT true,
  enforce_expiry boolean NOT NULL DEFAULT true,
  rotated_from uuid REFERENCES public.ls_dd_access_keys(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '60 days'),
  usage_count integer NOT NULL DEFAULT 0,
  last_used_at timestamptz,
  created_by text NOT NULL DEFAULT 'system',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ls_dd_access_keys_enabled ON public.ls_dd_access_keys (enabled, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ls_dd_access_keys_rotated_from ON public.ls_dd_access_keys (rotated_from);
ALTER TABLE public.ls_dd_access_keys ENABLE ROW LEVEL SECURITY;
CREATE POLICY "ls_dd_keys_deny_all" ON public.ls_dd_access_keys FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- 2. 門戶安全設定表
CREATE TABLE IF NOT EXISTS public.ls_dd_portal_config (
  key text PRIMARY KEY,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by text NOT NULL DEFAULT 'system',
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.ls_dd_portal_config ENABLE ROW LEVEL SECURITY;
CREATE POLICY "ls_dd_config_deny_all" ON public.ls_dd_portal_config FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- 3. 金鑰與決策操作稽核日誌表
CREATE TABLE IF NOT EXISTS public.ls_dd_audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_label text NOT NULL,
  action text NOT NULL,
  target text,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ls_dd_audit_logs_created ON public.ls_dd_audit_logs (created_at DESC);
ALTER TABLE public.ls_dd_audit_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "ls_dd_logs_deny_all" ON public.ls_dd_audit_logs FOR ALL TO anon, authenticated USING (false) WITH CHECK (false);

-- 4. 總監移交接管決策閘門表 (ls_dd_gates)
CREATE TABLE IF NOT EXISTS public.ls_dd_gates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_slug text NOT NULL DEFAULT 'tainan-leadsun-20mw',
  gate_key text NOT NULL,
  status text NOT NULL DEFAULT 'hold'
    CHECK (status = ANY (ARRAY['pending'::text, 'go'::text, 'conditional'::text, 'hold'::text, 'stop_loss'::text])),
  owner_name text NOT NULL DEFAULT '',
  cut_off_verdict text NOT NULL DEFAULT '',
  evidence_note text NOT NULL DEFAULT '',
  updated_by_label text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_slug, gate_key)
);
CREATE INDEX IF NOT EXISTS idx_ls_dd_gates_project ON public.ls_dd_gates (project_slug);
ALTER TABLE public.ls_dd_gates ENABLE ROW LEVEL SECURITY;

-- 5. 決策暨行動方案追蹤表 (ls_dd_actions)
CREATE TABLE IF NOT EXISTS public.ls_dd_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_slug text NOT NULL DEFAULT 'tainan-leadsun-20mw',
  action_key text NOT NULL,
  priority text NOT NULL DEFAULT 'P1'
    CHECK (priority = ANY (ARRAY['P0'::text, 'P1'::text, 'P2'::text])),
  category text NOT NULL DEFAULT '法務合約',
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  clause_ref text NOT NULL DEFAULT '',
  exposure_ntd text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'todo'
    CHECK (status = ANY (ARRAY['todo'::text, 'in_progress'::text, 'blocked'::text, 'done'::text])),
  completed boolean NOT NULL DEFAULT false,
  assignee text NOT NULL DEFAULT '',
  due_date date,
  evidence_note text NOT NULL DEFAULT '',
  slide_no integer DEFAULT 1,
  sort_order integer NOT NULL DEFAULT 100,
  updated_by_label text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_slug, action_key)
);
CREATE INDEX IF NOT EXISTS idx_ls_dd_actions_project_sort ON public.ls_dd_actions (project_slug, sort_order ASC);
ALTER TABLE public.ls_dd_actions ENABLE ROW LEVEL SECURITY;

-- 6. 移交盡調風險稽核與會議紀錄表 (ls_dd_notes)
CREATE TABLE IF NOT EXISTS public.ls_dd_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_slug text NOT NULL DEFAULT 'tainan-leadsun-20mw',
  meeting_id text NOT NULL DEFAULT 'M01',
  category text NOT NULL DEFAULT '移交稽核'
    CHECK (category = ANY (ARRAY['移交稽核'::text, '法務存證'::text, '財務重算'::text, '技術圖說'::text, '外部介面'::text, '會議決議'::text])),
  severity text NOT NULL DEFAULT 'high'
    CHECK (severity = ANY (ARRAY['critical'::text, 'high'::text, 'medium'::text, 'info'::text])),
  slide_no integer,
  title text NOT NULL,
  content text NOT NULL,
  author_label text NOT NULL DEFAULT '事業部總監',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ls_dd_notes_project_created ON public.ls_dd_notes (project_slug, created_at DESC);
ALTER TABLE public.ls_dd_notes ENABLE ROW LEVEL SECURITY;

-- 7. 可擴充各次會議簡報索引表 (ls_dd_meetings)
CREATE TABLE IF NOT EXISTS public.ls_dd_meetings (
  id text PRIMARY KEY,
  project_slug text NOT NULL DEFAULT 'tainan-leadsun-20mw',
  stage text NOT NULL,
  meeting_date text NOT NULL,
  title text NOT NULL,
  subtitle text NOT NULL DEFAULT '',
  verdict text NOT NULL DEFAULT '規劃中',
  status text NOT NULL DEFAULT 'planned'
    CHECK (status = ANY (ARRAY['ready'::text, 'in_prep'::text, 'planned'::text])),
  deck_url text NOT NULL DEFAULT '',
  duration text NOT NULL DEFAULT '10 分鐘',
  slide_count integer NOT NULL DEFAULT 16,
  svg_count integer NOT NULL DEFAULT 12,
  highlights jsonb NOT NULL DEFAULT '[]'::jsonb,
  tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  sort_order integer NOT NULL DEFAULT 10,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ls_dd_meetings_sort ON public.ls_dd_meetings (sort_order ASC);
ALTER TABLE public.ls_dd_meetings ENABLE ROW LEVEL SECURITY;

-- 8. 嚴格基於 app_metadata 之 RLS 行級安全策略
CREATE POLICY "ls_dd_gates_select" ON public.ls_dd_gates
  FOR SELECT TO authenticated
  USING (COALESCE((((SELECT auth.jwt()) -> 'app_metadata' ->> 'ls_dd_authorized'))::boolean, false) = true);

CREATE POLICY "ls_dd_gates_insert" ON public.ls_dd_gates
  FOR INSERT TO authenticated
  WITH CHECK (COALESCE((((SELECT auth.jwt()) -> 'app_metadata' ->> 'ls_dd_can_edit'))::boolean, false) = true);

CREATE POLICY "ls_dd_gates_update" ON public.ls_dd_gates
  FOR UPDATE TO authenticated
  USING (COALESCE((((SELECT auth.jwt()) -> 'app_metadata' ->> 'ls_dd_can_edit'))::boolean, false) = true)
  WITH CHECK (COALESCE((((SELECT auth.jwt()) -> 'app_metadata' ->> 'ls_dd_can_edit'))::boolean, false) = true);

CREATE POLICY "ls_dd_actions_select" ON public.ls_dd_actions
  FOR SELECT TO authenticated
  USING (COALESCE((((SELECT auth.jwt()) -> 'app_metadata' ->> 'ls_dd_authorized'))::boolean, false) = true);

CREATE POLICY "ls_dd_actions_insert" ON public.ls_dd_actions
  FOR INSERT TO authenticated
  WITH CHECK (COALESCE((((SELECT auth.jwt()) -> 'app_metadata' ->> 'ls_dd_can_edit'))::boolean, false) = true);

CREATE POLICY "ls_dd_actions_update" ON public.ls_dd_actions
  FOR UPDATE TO authenticated
  USING (COALESCE((((SELECT auth.jwt()) -> 'app_metadata' ->> 'ls_dd_can_edit'))::boolean, false) = true)
  WITH CHECK (COALESCE((((SELECT auth.jwt()) -> 'app_metadata' ->> 'ls_dd_can_edit'))::boolean, false) = true);

CREATE POLICY "ls_dd_actions_delete" ON public.ls_dd_actions
  FOR DELETE TO authenticated
  USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'ls_dd_role') = 'admin');

CREATE POLICY "ls_dd_notes_select" ON public.ls_dd_notes
  FOR SELECT TO authenticated
  USING (COALESCE((((SELECT auth.jwt()) -> 'app_metadata' ->> 'ls_dd_authorized'))::boolean, false) = true);

CREATE POLICY "ls_dd_notes_insert" ON public.ls_dd_notes
  FOR INSERT TO authenticated
  WITH CHECK (COALESCE((((SELECT auth.jwt()) -> 'app_metadata' ->> 'ls_dd_can_edit'))::boolean, false) = true);

CREATE POLICY "ls_dd_notes_update" ON public.ls_dd_notes
  FOR UPDATE TO authenticated
  USING (COALESCE((((SELECT auth.jwt()) -> 'app_metadata' ->> 'ls_dd_can_edit'))::boolean, false) = true)
  WITH CHECK (COALESCE((((SELECT auth.jwt()) -> 'app_metadata' ->> 'ls_dd_can_edit'))::boolean, false) = true);

CREATE POLICY "ls_dd_notes_delete" ON public.ls_dd_notes
  FOR DELETE TO authenticated
  USING (COALESCE((((SELECT auth.jwt()) -> 'app_metadata' ->> 'ls_dd_can_edit'))::boolean, false) = true);

CREATE POLICY "ls_dd_meetings_select" ON public.ls_dd_meetings
  FOR SELECT TO authenticated
  USING (COALESCE((((SELECT auth.jwt()) -> 'app_metadata' ->> 'ls_dd_authorized'))::boolean, false) = true);

CREATE POLICY "ls_dd_meetings_insert" ON public.ls_dd_meetings
  FOR INSERT TO authenticated
  WITH CHECK (((SELECT auth.jwt()) -> 'app_metadata' ->> 'ls_dd_role') = 'admin');

CREATE POLICY "ls_dd_meetings_update" ON public.ls_dd_meetings
  FOR UPDATE TO authenticated
  USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'ls_dd_role') = 'admin')
  WITH CHECK (((SELECT auth.jwt()) -> 'app_metadata' ->> 'ls_dd_role') = 'admin');

CREATE POLICY "ls_dd_meetings_delete" ON public.ls_dd_meetings
  FOR DELETE TO authenticated
  USING (((SELECT auth.jwt()) -> 'app_metadata' ->> 'ls_dd_role') = 'admin');
