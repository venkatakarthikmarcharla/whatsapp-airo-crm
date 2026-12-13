-- ============================================================
-- 071_lead_forms.sql
--
-- Lead forms: public web forms (served at /f/<slug>) that create or
-- update a contact and immediately send that contact an approved
-- WhatsApp template.
--
--   lead_forms              — the form definition (fields, template,
--                             tags to apply). Account-scoped.
--   lead_form_submissions   — one row per submission, with the
--                             answers and whether the WhatsApp
--                             message went out.
--
-- Public visitors never touch these tables directly: the public
-- read/submit endpoints use the service-role client and scope every
-- query by slug + is_active. So there is no anon policy here.
-- ============================================================

CREATE TABLE IF NOT EXISTS lead_forms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  -- Author / audit only — never used for tenancy isolation.
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  -- Public URL segment. Globally unique because /f/<slug> has no
  -- account in the path.
  slug TEXT NOT NULL UNIQUE
    CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])$'),
  title TEXT NOT NULL,
  description TEXT,
  -- [{ key, label, type, required, options? }] — validated app-side
  -- (src/lib/lead-forms/schema.ts). Always contains a 'phone' field.
  fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  -- Country calling code (digits only) prepended when a visitor types
  -- a local number without '+', e.g. '91' for India.
  default_country_code TEXT NOT NULL DEFAULT '91'
    CHECK (default_country_code ~ '^[0-9]{1,4}$'),
  -- Approved template sent on submit. NULL = save the lead only.
  template_name TEXT,
  template_language TEXT,
  -- One entry per {{n}} body variable: the field key whose answer
  -- fills it (e.g. ["name"]).
  template_params JSONB NOT NULL DEFAULT '[]'::jsonb,
  -- Tag names applied to the contact (created if missing).
  tags TEXT[] NOT NULL DEFAULT '{}',
  success_message TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  submission_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lead_forms_account ON lead_forms(account_id);

CREATE TABLE IF NOT EXISTS lead_form_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  form_id UUID NOT NULL REFERENCES lead_forms(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  contact_id UUID REFERENCES contacts(id) ON DELETE SET NULL,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  message_status TEXT NOT NULL DEFAULT 'skipped'
    CHECK (message_status IN ('sent', 'failed', 'skipped')),
  message_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lead_form_submissions_form
  ON lead_form_submissions(form_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_lead_form_submissions_account
  ON lead_form_submissions(account_id);

ALTER TABLE lead_forms ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_form_submissions ENABLE ROW LEVEL SECURITY;

-- Any member reads; agent+ manages forms (writes go through the API
-- with an explicit role check, these policies are defence in depth).
DROP POLICY IF EXISTS lead_forms_select ON lead_forms;
DROP POLICY IF EXISTS lead_forms_insert ON lead_forms;
DROP POLICY IF EXISTS lead_forms_update ON lead_forms;
DROP POLICY IF EXISTS lead_forms_delete ON lead_forms;
CREATE POLICY lead_forms_select ON lead_forms FOR SELECT
  USING (is_account_member(account_id));
CREATE POLICY lead_forms_insert ON lead_forms FOR INSERT
  WITH CHECK (is_account_member(account_id, 'agent'));
CREATE POLICY lead_forms_update ON lead_forms FOR UPDATE
  USING (is_account_member(account_id, 'agent'));
CREATE POLICY lead_forms_delete ON lead_forms FOR DELETE
  USING (is_account_member(account_id, 'agent'));

-- Submissions are written only by the service role (public submit).
DROP POLICY IF EXISTS lead_form_submissions_select ON lead_form_submissions;
CREATE POLICY lead_form_submissions_select ON lead_form_submissions FOR SELECT
  USING (is_account_member(account_id));
REVOKE INSERT, UPDATE ON lead_form_submissions FROM authenticated;

DROP TRIGGER IF EXISTS set_updated_at ON lead_forms;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON lead_forms
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- Atomic counter bump from the submit endpoint.
CREATE OR REPLACE FUNCTION public.increment_lead_form_submissions(p_form_id UUID)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE lead_forms SET submission_count = submission_count + 1 WHERE id = p_form_id;
$$;
ALTER FUNCTION public.increment_lead_form_submissions(UUID) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.increment_lead_form_submissions(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_lead_form_submissions(UUID) TO service_role;

-- redeem_invitation refuses to delete an old personal account that
-- still holds data. Re-declared (body unchanged from 047) so it also
-- checks the two lead-form tables.
CREATE OR REPLACE FUNCTION public.redeem_invitation(
  p_token_hash TEXT
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_inv account_invitations%ROWTYPE;
  v_old_account_id UUID;
  v_old_account_owner UUID;
  v_has_other_members BOOLEAN;
  v_has_data BOOLEAN;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inv
  FROM account_invitations
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found' USING ERRCODE = '22023';
  END IF;
  IF v_inv.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Invitation has already been redeemed'
      USING ERRCODE = '22023';
  END IF;
  IF v_inv.expires_at <= NOW() THEN
    RAISE EXCEPTION 'Invitation has expired' USING ERRCODE = '22023';
  END IF;

  SELECT p.account_id, a.owner_user_id
  INTO v_old_account_id, v_old_account_owner
  FROM profiles p
  JOIN accounts a ON a.id = p.account_id
  WHERE p.user_id = v_caller_id
  FOR UPDATE OF p, a;

  IF v_old_account_id IS NULL THEN
    RAISE EXCEPTION 'Caller has no profile' USING ERRCODE = '42501';
  END IF;

  IF v_old_account_id = v_inv.account_id THEN
    RAISE EXCEPTION 'You are already a member of this account'
      USING ERRCODE = '23505';
  END IF;

  IF v_old_account_owner <> v_caller_id THEN
    RAISE EXCEPTION 'You are already in a shared account; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE account_id = v_old_account_id
      AND user_id <> v_caller_id
  ) INTO v_has_other_members;

  IF v_has_other_members THEN
    RAISE EXCEPTION 'Your account has other members; remove them or transfer ownership before joining another account'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM contacts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM conversations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM broadcasts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_logs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_pending_executions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flows WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flow_runs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM pipelines WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM deals WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM message_templates WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM tags WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM custom_fields WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM contact_notes WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM whatsapp_config WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM api_keys WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM webhook_endpoints WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM quick_replies WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM lead_forms WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM lead_form_submissions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM notifications WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_configs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_documents WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_chunks WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_usage_log WHERE account_id = v_old_account_id
    LIMIT 1
  ) INTO v_has_data;

  IF v_has_data THEN
    RAISE EXCEPTION 'Your account already contains data; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  UPDATE profiles
  SET account_id = v_inv.account_id,
      account_role = v_inv.role
  WHERE user_id = v_caller_id;

  UPDATE account_invitations
  SET accepted_at = NOW(),
      accepted_by_user_id = v_caller_id
  WHERE id = v_inv.id;

  DELETE FROM accounts WHERE id = v_old_account_id;

  RETURN v_inv.account_id;
END;
$$;
ALTER FUNCTION public.redeem_invitation(TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.redeem_invitation(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.redeem_invitation(TEXT) TO authenticated;
