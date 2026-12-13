import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import {
  checkRateLimit,
  getClientIp,
  rateLimitResponse,
  RATE_LIMITS,
} from '@/lib/rate-limit'
import {
  isValidSlug,
  toPublicForm,
  validateSubmission,
  type LeadForm,
} from '@/lib/lead-forms/schema'
import { processLeadSubmission } from '@/lib/lead-forms/submit'

// Public, unauthenticated lead-form endpoint used by /f/<slug>.
//   GET  — the form's public definition (no account data).
//   POST — submit answers: saves the lead and sends the WhatsApp
//          template configured on the form.

async function loadActiveForm(slug: string): Promise<LeadForm | null> {
  if (!isValidSlug(slug)) return null
  const { data } = await supabaseAdmin()
    .from('lead_forms')
    .select('*')
    .eq('slug', slug)
    .eq('is_active', true)
    .maybeSingle()
  return (data as LeadForm | null) ?? null
}

function notFound() {
  return NextResponse.json({ error: 'This form is not available' }, { status: 404 })
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params
  const form = await loadActiveForm(slug)
  if (!form) return notFound()
  return NextResponse.json({ form: toPublicForm(form) })
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params

  const ip = getClientIp(request)
  const ipLimit = checkRateLimit(`lead-form:${ip}`, RATE_LIMITS.leadFormSubmit)
  if (!ipLimit.success) return rateLimitResponse(ipLimit)

  const form = await loadActiveForm(slug)
  if (!form) return notFound()

  const formLimit = checkRateLimit(`lead-form-slug:${form.id}`, RATE_LIMITS.leadFormSubmitPerForm)
  if (!formLimit.success) return rateLimitResponse(formLimit)

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  // Honeypot: real visitors never fill the hidden "website" field.
  if (body && typeof body.website === 'string' && body.website.trim() !== '') {
    return NextResponse.json({ ok: true })
  }

  const parsed = validateSubmission(form, body?.answers)
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 })

  try {
    const outcome = await processLeadSubmission(supabaseAdmin(), form, parsed.value)
    return NextResponse.json({
      ok: true,
      whatsapp_sent: outcome.messageStatus === 'sent',
    })
  } catch (err) {
    console.error('[public/forms] submit failed:', err)
    return NextResponse.json(
      { error: 'Something went wrong. Please try again.' },
      { status: 500 },
    )
  }
}
