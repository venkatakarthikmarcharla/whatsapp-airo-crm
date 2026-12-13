import { NextResponse } from 'next/server'
import { getCurrentAccount, requireRole, toErrorResponse } from '@/lib/auth/account'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { isUuid } from '@/lib/api/v1/pagination'
import { validateFormInput } from '@/lib/lead-forms/schema'

// Single lead form: read with its latest submissions, replace, delete.
// The service-role client bypasses RLS, so every write is scoped by
// account_id after an explicit role check.

function notFound() {
  return NextResponse.json({ error: 'Form not found' }, { status: 404 })
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  if (!isUuid(id)) return notFound()
  try {
    const { supabase } = await getCurrentAccount()
    const { data: form, error } = await supabase
      .from('lead_forms')
      .select('*')
      .eq('id', id)
      .maybeSingle()
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    if (!form) return notFound()

    const { data: submissions, error: subErr } = await supabase
      .from('lead_form_submissions')
      .select('id, contact_id, data, message_status, message_error, created_at')
      .eq('form_id', id)
      .order('created_at', { ascending: false })
      .limit(200)
    if (subErr) return NextResponse.json({ error: subErr.message }, { status: 500 })

    return NextResponse.json({ form, submissions: submissions ?? [] })
  } catch (err) {
    return toErrorResponse(err)
  }
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  let ctx
  try {
    ctx = await requireRole('agent')
  } catch (err) {
    return toErrorResponse(err)
  }
  if (!isUuid(id)) return notFound()

  const body = await request.json().catch(() => null)
  const parsed = validateFormInput(body)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })

  const { data, error } = await supabaseAdmin()
    .from('lead_forms')
    .update(parsed.value)
    .eq('id', id)
    .eq('account_id', ctx.accountId)
    .select()
    .maybeSingle()
  if (error) {
    if (error.code === '23505') {
      return NextResponse.json(
        { error: 'That link name is already taken. Choose another.' },
        { status: 409 },
      )
    }
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
  if (!data) return notFound()
  return NextResponse.json({ form: data })
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  let ctx
  try {
    ctx = await requireRole('agent')
  } catch (err) {
    return toErrorResponse(err)
  }
  if (!isUuid(id)) return notFound()

  const { error } = await supabaseAdmin()
    .from('lead_forms')
    .delete()
    .eq('id', id)
    .eq('account_id', ctx.accountId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
