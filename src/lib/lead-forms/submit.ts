// ============================================================
// Lead form submission: save the lead, tag it, send the WhatsApp
// template, record the result. Server-only (service-role client).
//
// Order matters: the contact and submission are saved FIRST so a
// lead is never lost when WhatsApp is not configured or Meta rejects
// the send. The send outcome is recorded on the submission row.
// ============================================================

import type { SupabaseClient } from '@supabase/supabase-js';

import {
  addContactTags,
  findOrCreateContact,
  resolveAuditUserId,
} from '@/lib/api/v1/contacts';
import { resolveConversationByPhone } from '@/lib/whatsapp/resolve-conversation';
import { engineSendTemplate } from '@/lib/automations/meta-send';
import { runAutomationsForTrigger } from '@/lib/automations/engine';
import {
  templateParamValues,
  type CleanSubmission,
  type LeadForm,
} from './schema';

export interface SubmitOutcome {
  submissionId: string;
  contactId: string;
  messageStatus: 'sent' | 'failed' | 'skipped';
}

export async function processLeadSubmission(
  db: SupabaseClient,
  form: LeadForm,
  submission: CleanSubmission,
): Promise<SubmitOutcome> {
  const accountId = form.account_id;
  const auditUserId = await resolveAuditUserId(db, accountId);

  // 1. Contact (dedupes by phone; an existing contact keeps its name).
  const { id: contactId, created } = await findOrCreateContact(db, accountId, auditUserId, {
    phone: `+${submission.phone}`,
    name: submission.name,
    email: submission.email,
  });

  // 2. Save the submission before anything that can fail remotely.
  const { data: row, error: insertErr } = await db
    .from('lead_form_submissions')
    .insert({
      form_id: form.id,
      account_id: accountId,
      contact_id: contactId,
      data: submission.data,
      message_status: form.template_name ? 'failed' : 'skipped',
      message_error: form.template_name ? 'Not sent yet' : null,
    })
    .select('id')
    .single();
  if (insertErr || !row) {
    console.error('[lead-forms] submission insert failed:', insertErr);
    throw new Error('Failed to save submission');
  }
  await db.rpc('increment_lead_form_submissions', { p_form_id: form.id });

  // 3. Tags ("lead form" bookkeeping). A tag failure must not block
  //    the WhatsApp message.
  if (form.tags.length > 0) {
    try {
      await addContactTags(db, accountId, auditUserId, contactId, form.tags);
    } catch (err) {
      console.error('[lead-forms] tagging failed:', err);
    }
  }

  // 4. WhatsApp template.
  let messageStatus: SubmitOutcome['messageStatus'] = 'skipped';
  let conversationId: string | null = null;
  if (form.template_name) {
    try {
      const conv = await resolveConversationByPhone(
        db,
        accountId,
        `+${submission.phone}`,
        submission.name,
      );
      conversationId = conv.conversationId;
      await engineSendTemplate({
        accountId,
        userId: auditUserId,
        conversationId: conv.conversationId,
        contactId: conv.contactId,
        templateName: form.template_name,
        language: form.template_language ?? undefined,
        params: templateParamValues(form.template_params, submission.data),
      });
      messageStatus = 'sent';
      await db
        .from('lead_form_submissions')
        .update({ message_status: 'sent', message_error: null })
        .eq('id', row.id);
    } catch (err) {
      messageStatus = 'failed';
      const message = err instanceof Error ? err.message : String(err);
      console.error('[lead-forms] WhatsApp send failed:', message);
      await db
        .from('lead_form_submissions')
        .update({ message_status: 'failed', message_error: message.slice(0, 500) })
        .eq('id', row.id);
    }
  }

  // 5. Let "new contact" automations run, same as an inbound message.
  if (created) {
    await runAutomationsForTrigger({
      accountId,
      triggerType: 'new_contact_created',
      contactId,
      context: conversationId ? { conversation_id: conversationId } : undefined,
    });
  }

  return { submissionId: row.id, contactId, messageStatus };
}
