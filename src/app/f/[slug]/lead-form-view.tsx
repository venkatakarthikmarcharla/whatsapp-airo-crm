'use client'

import { useState } from 'react'
import { CheckCircle2, Loader2 } from 'lucide-react'
import type { PublicLeadForm } from '@/lib/lead-forms/schema'
import { BRAND } from '@/lib/brand'

// Light, brand-coloured public form. Styled with fixed colours (not the
// dashboard theme tokens) so it looks the same for every visitor.

const inputClass =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-[15px] text-slate-900 outline-none placeholder:text-slate-400 focus:border-[#0f7a35] focus:ring-2 focus:ring-[#0f7a35]/15'

export function LeadFormView({ form }: { form: PublicLeadForm }) {
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [website, setWebsite] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  const [logoOk, setLogoOk] = useState(true)

  const set = (key: string, value: string) => setAnswers((a) => ({ ...a, [key]: value }))

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitting(true)
    setError(null)
    try {
      const res = await fetch(`/api/public/forms/${encodeURIComponent(form.slug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers, website }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data?.error || 'Something went wrong. Please try again.')
        return
      }
      setDone(true)
    } catch {
      setError('Could not reach the server. Check your connection and try again.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900" style={{ colorScheme: 'light' }}>
      <div className="mx-auto max-w-md px-5 py-10">
        <div className="mb-8 flex justify-center">
          {logoOk ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={BRAND.logo}
              alt={BRAND.name}
              className="h-16 w-auto object-contain"
              onError={() => setLogoOk(false)}
            />
          ) : (
            <div className="text-2xl font-extrabold tracking-tight" style={{ color: BRAND.colors.navy }}>
              {BRAND.shortName}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          {done ? (
            <div className="py-8 text-center">
              <CheckCircle2 className="mx-auto h-14 w-14" style={{ color: BRAND.colors.green }} />
              <h1 className="mt-4 text-lg font-semibold">Thank you!</h1>
              <p className="mt-2 text-slate-600">
                {form.success_message ||
                  'We have sent you a message on WhatsApp. Our team will contact you shortly.'}
              </p>
            </div>
          ) : (
            <form onSubmit={onSubmit} className="space-y-4" noValidate={false}>
              <div>
                <h1 className="text-xl font-semibold">{form.title}</h1>
                {form.description && (
                  <p className="mt-1 whitespace-pre-line text-slate-600">{form.description}</p>
                )}
              </div>

              {form.fields.map((f) => {
                const id = `field-${f.key}`
                const value = answers[f.key] ?? ''
                return (
                  <div key={f.key}>
                    <label htmlFor={id} className="mb-1.5 block text-sm font-medium">
                      {f.label}
                      {f.required && <span className="text-[#d9232d]"> *</span>}
                    </label>
                    {f.type === 'textarea' ? (
                      <textarea
                        id={id}
                        rows={3}
                        required={f.required}
                        value={value}
                        onChange={(e) => set(f.key, e.target.value)}
                        className={inputClass}
                      />
                    ) : f.type === 'select' ? (
                      <select
                        id={id}
                        required={f.required}
                        value={value}
                        onChange={(e) => set(f.key, e.target.value)}
                        className={inputClass}
                      >
                        <option value="">Choose…</option>
                        {(f.options ?? []).map((o) => (
                          <option key={o} value={o}>
                            {o}
                          </option>
                        ))}
                      </select>
                    ) : f.type === 'phone' ? (
                      <div className="flex">
                        <span className="inline-flex items-center rounded-l-lg border border-r-0 border-slate-300 bg-slate-100 px-3 text-slate-600">
                          +{form.default_country_code}
                        </span>
                        <input
                          id={id}
                          type="tel"
                          inputMode="tel"
                          autoComplete="tel-national"
                          required
                          value={value}
                          onChange={(e) => set(f.key, e.target.value)}
                          placeholder="98765 43210"
                          className={`${inputClass} rounded-l-none`}
                        />
                      </div>
                    ) : (
                      <input
                        id={id}
                        type={f.type === 'email' ? 'email' : 'text'}
                        autoComplete={f.key === 'name' ? 'name' : f.type === 'email' ? 'email' : undefined}
                        required={f.required}
                        value={value}
                        onChange={(e) => set(f.key, e.target.value)}
                        className={inputClass}
                      />
                    )}
                  </div>
                )
              })}

              {/* Honeypot — hidden from people, filled by bots. */}
              <input
                type="text"
                name="website"
                tabIndex={-1}
                autoComplete="off"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                className="hidden"
                aria-hidden="true"
              />

              {error && (
                <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-[#b3141d]">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="flex w-full items-center justify-center gap-2 rounded-lg py-3 font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
                style={{ backgroundColor: BRAND.colors.green }}
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                Submit
              </button>
              <p className="text-center text-xs text-slate-500">
                By submitting, you agree to receive messages from {BRAND.name} on WhatsApp.
              </p>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}
