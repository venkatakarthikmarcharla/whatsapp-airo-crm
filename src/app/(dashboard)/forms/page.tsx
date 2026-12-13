'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  ArrowLeft,
  ClipboardList,
  Copy,
  ExternalLink,
  Loader2,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { useAuth } from '@/hooks/use-auth'
import { LeadFormEditor } from '@/components/lead-forms/form-editor'
import type { LeadForm } from '@/lib/lead-forms/schema'

interface Submission {
  id: string
  contact_id: string | null
  data: Record<string, string>
  message_status: 'sent' | 'failed' | 'skipped'
  message_error: string | null
  created_at: string
}

type View =
  | { mode: 'list' }
  | { mode: 'edit'; form: LeadForm | null }
  | { mode: 'responses'; form: LeadForm }

function publicUrl(slug: string) {
  return `${window.location.origin}/f/${slug}`
}

const STATUS_BADGE: Record<Submission['message_status'], { label: string; className: string }> = {
  sent: { label: 'WhatsApp sent', className: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' },
  failed: { label: 'Not sent', className: 'bg-red-500/10 text-red-600 dark:text-red-400' },
  skipped: { label: 'No message', className: 'bg-muted text-muted-foreground' },
}

export default function LeadFormsPage() {
  const { accountRole } = useAuth()
  const canEdit = accountRole !== 'viewer'
  const [forms, setForms] = useState<LeadForm[]>([])
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState<View>({ mode: 'list' })
  const [submissions, setSubmissions] = useState<Submission[] | null>(null)

  const load = useCallback(async () => {
    const res = await fetch('/api/lead-forms')
    const data = await res.json().catch(() => ({}))
    if (res.ok) setForms(data.forms ?? [])
    else toast.error(data?.error || 'Could not load forms')
    setLoading(false)
  }, [])

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const res = await fetch('/api/lead-forms')
      const data = await res.json().catch(() => ({}))
      if (cancelled) return
      if (res.ok) setForms(data.forms ?? [])
      else toast.error(data?.error || 'Could not load forms')
      setLoading(false)
    })()
    return () => {
      cancelled = true
    }
  }, [])

  async function openResponses(form: LeadForm) {
    setView({ mode: 'responses', form })
    setSubmissions(null)
    const res = await fetch(`/api/lead-forms/${form.id}`)
    const data = await res.json().catch(() => ({}))
    if (res.ok) setSubmissions(data.submissions ?? [])
    else toast.error(data?.error || 'Could not load responses')
  }

  async function remove(form: LeadForm) {
    if (!window.confirm(`Delete “${form.name}” and all its responses? The contacts stay in your CRM.`)) return
    const res = await fetch(`/api/lead-forms/${form.id}`, { method: 'DELETE' })
    if (res.ok) {
      toast.success('Form deleted')
      setForms((fs) => fs.filter((f) => f.id !== form.id))
    } else {
      const data = await res.json().catch(() => ({}))
      toast.error(data?.error || 'Could not delete the form')
    }
  }

  function copyLink(slug: string) {
    navigator.clipboard.writeText(publicUrl(slug)).then(
      () => toast.success('Link copied'),
      () => toast.error('Could not copy the link'),
    )
  }

  if (view.mode === 'edit') {
    return (
      <div className="mx-auto max-w-3xl">
        <Button variant="ghost" size="sm" className="mb-4" onClick={() => setView({ mode: 'list' })}>
          <ArrowLeft /> Back to forms
        </Button>
        <h1 className="mb-6 text-2xl font-bold tracking-tight">{view.form ? 'Edit form' : 'New lead form'}</h1>
        <LeadFormEditor
          form={view.form}
          onCancel={() => setView({ mode: 'list' })}
          onSaved={() => {
            setView({ mode: 'list' })
            load()
          }}
        />
      </div>
    )
  }

  if (view.mode === 'responses') {
    const form = view.form
    return (
      <div>
        <Button variant="ghost" size="sm" className="mb-4" onClick={() => setView({ mode: 'list' })}>
          <ArrowLeft /> Back to forms
        </Button>
        <h1 className="text-2xl font-bold tracking-tight">{form.name}</h1>
        <p className="mt-1 text-sm text-muted-foreground">Latest 200 responses</p>
        <div className="mt-6 overflow-x-auto rounded-xl border border-border bg-card">
          {submissions === null ? (
            <div className="flex h-40 items-center justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-primary" />
            </div>
          ) : submissions.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted-foreground">No responses yet. Share the form link to start collecting leads.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="border-b border-border text-left text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Received</th>
                  {form.fields.map((f) => (
                    <th key={f.key} className="px-4 py-3 font-medium">
                      {f.label}
                    </th>
                  ))}
                  <th className="px-4 py-3 font-medium">WhatsApp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {submissions.map((s) => (
                  <tr key={s.id}>
                    <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                      {new Date(s.created_at).toLocaleString()}
                    </td>
                    {form.fields.map((f) => (
                      <td key={f.key} className="px-4 py-3">
                        {s.data[f.key] ?? ''}
                      </td>
                    ))}
                    <td className="px-4 py-3">
                      <span
                        title={s.message_error ?? undefined}
                        className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_BADGE[s.message_status].className}`}
                      >
                        {STATUS_BADGE[s.message_status].label}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    )
  }

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <ClipboardList className="h-6 w-6 text-primary" />
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Lead forms</h1>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Share a form link. Each person who fills it in is added to your contacts and gets your WhatsApp message instantly.
          </p>
        </div>
        {canEdit && (
          <Button onClick={() => setView({ mode: 'edit', form: null })}>
            <Plus /> New form
          </Button>
        )}
      </div>

      {loading ? (
        <div className="flex h-48 items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
      ) : forms.length === 0 ? (
        <div className="mt-8 rounded-xl border border-dashed border-border p-10 text-center">
          <p className="font-medium">No lead forms yet</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Create one for a campaign, a clinic camp or your website, then share its link or QR code.
          </p>
        </div>
      ) : (
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          {forms.map((form) => (
            <div key={form.id} className="flex flex-col rounded-xl border border-border bg-card p-5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="truncate font-semibold">{form.name}</h2>
                  <p className="truncate text-sm text-muted-foreground">/f/{form.slug}</p>
                </div>
                <Badge variant={form.is_active ? 'default' : 'secondary'}>{form.is_active ? 'Live' : 'Closed'}</Badge>
              </div>
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
                <span>{form.submission_count} responses</span>
                <span>{form.template_name ? `Sends “${form.template_name}”` : 'No auto message'}</span>
                {form.tags.length > 0 && <span>Tags: {form.tags.join(', ')}</span>}
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={() => copyLink(form.slug)}>
                  <Copy /> Copy link
                </Button>
                <Button variant="outline" size="sm" onClick={() => window.open(`/f/${form.slug}`, '_blank', 'noopener')}>
                  <ExternalLink /> Open
                </Button>
                <Button variant="outline" size="sm" onClick={() => openResponses(form)}>
                  Responses
                </Button>
                {canEdit && (
                  <>
                    <Button variant="ghost" size="sm" onClick={() => setView({ mode: 'edit', form })}>
                      <Pencil /> Edit
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => remove(form)}>
                      <Trash2 /> Delete
                    </Button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
