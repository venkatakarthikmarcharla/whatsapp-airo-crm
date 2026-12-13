import { describe, expect, it } from 'vitest'
import {
  countTemplateVariables,
  DEFAULT_FIELDS,
  normalizeLeadPhone,
  slugify,
  templateParamValues,
  validateFormInput,
  validateSubmission,
} from './schema'

describe('normalizeLeadPhone', () => {
  it('prepends the country code to a local number', () => {
    expect(normalizeLeadPhone('98765 43210', '91')).toBe('919876543210')
  })
  it('drops a trunk 0', () => {
    expect(normalizeLeadPhone('09876543210', '91')).toBe('919876543210')
  })
  it('keeps an international number', () => {
    expect(normalizeLeadPhone('+1 415 555 0123', '91')).toBe('14155550123')
    expect(normalizeLeadPhone('0014155550123', '91')).toBe('14155550123')
  })
  it('does not double the country code', () => {
    expect(normalizeLeadPhone('919876543210', '91')).toBe('919876543210')
  })
  it('rejects junk', () => {
    expect(normalizeLeadPhone('abc', '91')).toBeNull()
    expect(normalizeLeadPhone('', '91')).toBeNull()
  })
})

describe('validateFormInput', () => {
  const base = { name: 'Free Checkup Kondapur', fields: DEFAULT_FIELDS }

  it('accepts a minimal form and derives the slug', () => {
    const r = validateFormInput(base)
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.slug).toBe('free-checkup-kondapur')
      expect(r.value.title).toBe('Free Checkup Kondapur')
      expect(r.value.default_country_code).toBe('91')
    }
  })

  it('requires exactly one phone field', () => {
    const r = validateFormInput({ ...base, fields: [DEFAULT_FIELDS[0]] })
    expect(r.ok).toBe(false)
  })

  it('rejects template params that are not form fields', () => {
    const r = validateFormInput({ ...base, template_name: 'welcome', template_params: ['age'] })
    expect(r.ok).toBe(false)
  })

  it('requires options for dropdowns', () => {
    const r = validateFormInput({
      ...base,
      fields: [...DEFAULT_FIELDS, { key: 'area', label: 'Area', type: 'select', required: false }],
    })
    expect(r.ok).toBe(false)
  })
})

describe('validateSubmission', () => {
  const form = {
    default_country_code: '91',
    fields: [
      ...DEFAULT_FIELDS,
      { key: 'email', label: 'Email', type: 'email' as const, required: false },
      { key: 'area', label: 'Area', type: 'select' as const, required: true, options: ['Kondapur', 'Madhapur'] },
    ],
  }

  it('cleans a valid submission', () => {
    const r = validateSubmission(form, { name: ' Ravi ', phone: '98765 43210', area: 'Kondapur' })
    expect(r.ok).toBe(true)
    if (r.ok) {
      expect(r.value.phone).toBe('919876543210')
      expect(r.value.name).toBe('Ravi')
      expect(r.value.data.phone).toBe('+919876543210')
      expect(r.value.email).toBeNull()
    }
  })

  it('rejects missing required answers, bad emails and unknown options', () => {
    expect(validateSubmission(form, { phone: '9876543210', area: 'Kondapur' }).ok).toBe(false)
    expect(validateSubmission(form, { name: 'R', phone: '9876543210', area: 'Kondapur', email: 'x' }).ok).toBe(false)
    expect(validateSubmission(form, { name: 'R', phone: '9876543210', area: 'Paris' }).ok).toBe(false)
  })
})

describe('helpers', () => {
  it('slugify', () => {
    expect(slugify('  Hello, World!  ')).toBe('hello-world')
  })
  it('countTemplateVariables', () => {
    expect(countTemplateVariables('Hi {{1}}, see you at {{2}}')).toBe(2)
    expect(countTemplateVariables('No vars')).toBe(0)
  })
  it('templateParamValues', () => {
    expect(templateParamValues(['name', 'area'], { name: 'Ravi' })).toEqual(['Ravi', '-'])
  })
})
