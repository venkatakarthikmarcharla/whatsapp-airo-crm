'use client'

import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, Loader2, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { createClient } from '@/lib/supabase/client'
import type { MessageTemplate } from '@/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import {
  countTemplateVariables,
  DEFAULT_FIELDS,
  FIELD_TYPES,
  slugify,
  type LeadFieldType,
  type LeadForm,
  type LeadFormField,
} from '@/lib/lead-forms/schema'

const TYPE_LABELS: Record<LeadFieldType, string> = {
  text: 'Short text',
  email: 'Email',
  phone: 'WhatsApp number',
  textarea: 'Long text',
  select: 'Dropdown',
}

const selectClass =
  'h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50'

function keyFromLabel(label: string, taken: Set<string>): string {
  const base = (slugify(label).replace(/-/g, '_') || 'field').replace(/^[^a-z]+/, '') || 'field'
  let key = base.slice(0, 36)
  let n = 2
  while (taken.has(key)) key = `${base.slice(0, 34)}_${n++}`
  return key
}

interface Props {
  form: LeadForm | null
  onSaved: (form: LeadForm) => void
  onCancel: () => void
}

export function LeadFormEditor({ form, onSaved, onCancel }: Props) {
  const [name, setName] = useState(form?.name ?? '')
  const [slug, setSlug] = useState(form?.slug ?? '')
  const [slugTouched, setSlugTouched] = useState(!!form)
  const [title, setTitle] = useState(form?.title ?? '')
  const [description, setDescription] = useState(form?.description ?? '')
  const [fields, setFields] = useState<LeadFormField[]>(form?.fields ?? DEFAULT_FIELDS)
  const [countryCode, setCountryCode] = useState(form?.default_country_code ?? '91')
  const [templateName, setTemplateName] = useState(form?.template_name ?? '')
  const [templateLanguage, setTemplateLanguage] = useState(form?.template_language ?? '')
  const [templateParams, setTemplateParams] = useState<string[]>(form?.template_params ?? [])
  const [tags, setTags] = useState((form?.tags ?? ['lead']).join(', '))
  const [successMessage, setSuccessMessage] = useState(form?.success_message ?? '')
  const [isActive, setIsActive] = useState(form?.is_active ?? true)
  const [templates, setTemplates] = useState<MessageTemplate[]>([])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const supabase = createClient()
    supabase
      .from('message_templates')
      .select('*')
      .eq('status', 'APPROVED')
      .order('name')
      .then(({ data }) => setTemplates((data ?? []) as MessageTemplate[]))
  }, [])

  const selectedTemplate = useMemo(
    () =>
      templates.find(
        (t) => t.name === templateName && (t.language ?? '') === (templateLanguage ?? ''),
      ) ?? templates.find((t) => t.name === templateName) ?? null,
    [templates, templateName, templateLanguage],
  )
  const variableCount = countTemplateVariables(selectedTemplate?.body_text)

  // Keep one param slot per {{n}} in the chosen template.
  useEffect(() => {
    if (!selectedTemplate) return
    setTemplateParams((p) => {
      const next = p.slice(0, variableCount)
      while (next.length < variableCount) next.push(fields.find((f) => f.key === 'name')?.key ?? fields[0]?.key ?? '')
      return next
    })
  }, [selectedTemplate, variableCount, fields])

  const updateField = (i: number, patch: Partial<LeadFormField>) =>
    setFields((fs) => fs.map((f, idx) => (idx === i ? { ...f, ...patch } : f)))

  const addField = () =>
    setFields((fs) => {
      const taken = new Set(fs.map((f) => f.key))
      return [...fs, { key: keyFromLabel('question', taken), label: '', type: 'text', required: false }]
    })

  const move = (i: number, d: -1 | 1) =>
    setFields((fs) => {
      const j = i + d
      if (j < 0 || j >= fs.length) return fs
      const next = [...fs]
      ;[next[i], next[j]] = [next[j], next[i]]
      return next
    })

  async function save() {
    setSaving(true)
    try {
      const payload = {
        name,
        slug: slug || slugify(name),
        title: title || name,
        description,
        fields,
        default_country_code: countryCode,
        template_name: templateName || null,
        template_language: templateName ? selectedTemplate?.language ?? templateLanguage ?? null : null,
        template_params: templateName ? templateParams : [],
        tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
        success_message: successMessage,
        is_active: isActive,
      }
      const res = await fetch(form ? `/api/lead-forms/${form.id}` : '/api/lead-forms', {
        method: form ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data?.error || 'Could not save the form')
        return
      }
      toast.success('Form saved')
      onSaved(data.form as LeadForm)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      <section className="space-y-4 rounded-xl border border-border bg-card p-5">
        <h2 className="font-semibold">Basics</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="lf-name">Form name (only your team sees this)</Label>
            <Input
              id="lf-name"
              value={name}
              placeholder="Free health checkup – Kondapur"
              onChange={(e) => {
                setName(e.target.value)
                if (!slugTouched) setSlug(slugify(e.target.value))
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lf-slug">Link name</Label>
            <div className="flex items-center gap-1 text-sm text-muted-foreground">
              <span className="shrink-0">/f/</span>
              <Input
                id="lf-slug"
                value={slug}
                onChange={(e) => {
                  setSlugTouched(true)
                  setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))
                }}
              />
            </div>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="lf-title">Heading customers see</Label>
          <Input id="lf-title" value={title} placeholder="Book your free health checkup" onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="lf-desc">Short description (optional)</Label>
          <Textarea id="lf-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <div className="flex items-center gap-3">
          <Switch checked={isActive} onCheckedChange={(v: boolean) => setIsActive(v)} />
          <span className="text-sm">{isActive ? 'Accepting responses' : 'Closed (link shows “not available”)'}</span>
        </div>
      </section>

      <section className="space-y-3 rounded-xl border border-border bg-card p-5">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Questions</h2>
          <Button variant="outline" size="sm" onClick={addField}>
            <Plus /> Add question
          </Button>
        </div>
        {fields.map((f, i) => (
          <div key={i} className="grid items-end gap-2 rounded-lg border border-border p-3 sm:grid-cols-[1fr_160px_auto_auto]">
            <div className="space-y-1.5">
              <Label>Question</Label>
              <Input
                value={f.label}
                placeholder="e.g. Your area"
                onChange={(e) => {
                  const label = e.target.value
                  const patch: Partial<LeadFormField> = { label }
                  // New questions get a key from their label; keys of
                  // saved questions stay stable (submissions use them).
                  if (!form?.fields.some((x) => x.key === f.key) && f.key !== 'name' && f.key !== 'phone') {
                    const taken = new Set(fields.filter((_, idx) => idx !== i).map((x) => x.key))
                    patch.key = keyFromLabel(label, taken)
                  }
                  updateField(i, patch)
                }}
              />
              {f.type === 'select' && (
                <Input
                  value={(f.options ?? []).join(', ')}
                  placeholder="Options, separated by commas"
                  onChange={(e) => updateField(i, { options: e.target.value.split(',').map((o) => o.trimStart()) })}
                />
              )}
            </div>
            <div className="space-y-1.5">
              <Label>Type</Label>
              <select
                className={selectClass}
                value={f.type}
                onChange={(e) => updateField(i, { type: e.target.value as LeadFieldType })}
              >
                {FIELD_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {TYPE_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
            <label className="flex h-9 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={f.required || f.type === 'phone'}
                disabled={f.type === 'phone'}
                onChange={(e) => updateField(i, { required: e.target.checked })}
              />
              Required
            </label>
            <div className="flex h-9 items-center">
              <Button variant="ghost" size="icon-sm" aria-label="Move up" onClick={() => move(i, -1)}>
                <ArrowUp />
              </Button>
              <Button variant="ghost" size="icon-sm" aria-label="Move down" onClick={() => move(i, 1)}>
                <ArrowDown />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Remove question"
                disabled={f.type === 'phone'}
                onClick={() => setFields((fs) => fs.filter((_, idx) => idx !== i))}
              >
                <Trash2 />
              </Button>
            </div>
          </div>
        ))}
        <div className="flex items-center gap-2 pt-1 text-sm">
          <Label htmlFor="lf-cc">Default country code</Label>
          <span className="text-muted-foreground">+</span>
          <Input
            id="lf-cc"
            className="w-20"
            value={countryCode}
            onChange={(e) => setCountryCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
          />
          <span className="text-muted-foreground">added when a customer types a local number</span>
        </div>
      </section>

      <section className="space-y-4 rounded-xl border border-border bg-card p-5">
        <div>
          <h2 className="font-semibold">Automatic WhatsApp message</h2>
          <p className="text-sm text-muted-foreground">
            Sent to the customer&apos;s WhatsApp as soon as they submit. WhatsApp only allows
            Meta-approved templates for the first message.
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="lf-tpl">Template</Label>
          <select
            id="lf-tpl"
            className={selectClass}
            value={templateName ? `${templateName}::${templateLanguage ?? ''}` : ''}
            onChange={(e) => {
              const [n, lang] = e.target.value.split('::')
              setTemplateName(n ?? '')
              setTemplateLanguage(lang ?? '')
            }}
          >
            <option value="">Don&apos;t send a message (save the lead only)</option>
            {templates.map((t) => (
              <option key={t.id} value={`${t.name}::${t.language ?? ''}`}>
                {t.name} {t.language ? `(${t.language})` : ''}
              </option>
            ))}
            {templateName && !selectedTemplate && (
              <option value={`${templateName}::${templateLanguage ?? ''}`}>{templateName} (not approved)</option>
            )}
          </select>
          {templates.length === 0 && (
            <p className="text-xs text-muted-foreground">
              No approved templates yet. Create one under Broadcasts → Templates and wait for Meta&apos;s approval.
            </p>
          )}
        </div>
        {selectedTemplate && (
          <>
            <div className="whitespace-pre-wrap rounded-lg bg-muted p-3 text-sm">{selectedTemplate.body_text}</div>
            {templateParams.map((p, i) => (
              <div key={i} className="flex items-center gap-2 text-sm">
                <span className="w-16 shrink-0 font-mono">{`{{${i + 1}}}`}</span>
                <span className="text-muted-foreground">filled with</span>
                <select
                  className={selectClass}
                  value={p}
                  onChange={(e) =>
                    setTemplateParams((ps) => ps.map((x, idx) => (idx === i ? e.target.value : x)))
                  }
                >
                  {fields.map((f) => (
                    <option key={f.key} value={f.key}>
                      {f.label || f.key}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </>
        )}
      </section>

      <section className="space-y-4 rounded-xl border border-border bg-card p-5">
        <h2 className="font-semibold">After submitting</h2>
        <div className="space-y-1.5">
          <Label htmlFor="lf-tags">Tags added to the contact (comma separated)</Label>
          <Input id="lf-tags" value={tags} placeholder="lead, free-checkup" onChange={(e) => setTags(e.target.value)} />
          <p className="text-xs text-muted-foreground">Use these tags to pick the audience for a broadcast later.</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="lf-success">Thank-you message (optional)</Label>
          <Textarea
            id="lf-success"
            rows={2}
            value={successMessage}
            placeholder="We have sent you a message on WhatsApp. Our team will contact you shortly."
            onChange={(e) => setSuccessMessage(e.target.value)}
          />
        </div>
      </section>

      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button onClick={save} disabled={saving || !name.trim()}>
          {saving && <Loader2 className="animate-spin" />}
          Save form
        </Button>
      </div>
    </div>
  )
}
