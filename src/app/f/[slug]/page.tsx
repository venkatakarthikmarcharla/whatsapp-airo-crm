import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { supabaseAdmin } from '@/lib/automations/admin-client'
import { isValidSlug, toPublicForm, type LeadForm } from '@/lib/lead-forms/schema'
import { BRAND } from '@/lib/brand'
import { LeadFormView } from './lead-form-view'

// Public lead form at /f/<slug>. No login. The form definition is read
// server-side with the service-role client and only its public fields
// are passed to the browser.

async function loadForm(slug: string) {
  if (!isValidSlug(slug)) return null
  const { data } = await supabaseAdmin()
    .from('lead_forms')
    .select('*')
    .eq('slug', slug)
    .eq('is_active', true)
    .maybeSingle()
  return data ? toPublicForm(data as LeadForm) : null
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  const form = await loadForm(slug)
  return {
    title: { absolute: form ? `${form.title} — ${BRAND.name}` : BRAND.name },
    robots: { index: false, follow: false },
  }
}

export default async function PublicLeadFormPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const form = await loadForm(slug)
  if (!form) notFound()
  return <LeadFormView form={form} />
}
