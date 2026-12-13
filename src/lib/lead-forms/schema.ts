// ============================================================
// Lead forms — shared types and pure validation.
//
// Used by the dashboard API (validating a form definition), the
// public submit endpoint (validating a visitor's answers) and the
// public page (rendering). No I/O here so it is unit-testable.
// ============================================================

import { parseInternationalPhone } from '@/lib/whatsapp/phone-utils';

export const FIELD_TYPES = ['text', 'email', 'phone', 'textarea', 'select'] as const;
export type LeadFieldType = (typeof FIELD_TYPES)[number];

export interface LeadFormField {
  /** Stable key, used in submission data and template params. */
  key: string;
  label: string;
  type: LeadFieldType;
  required: boolean;
  /** Choices, only for type 'select'. */
  options?: string[];
}

export interface LeadForm {
  id: string;
  account_id: string;
  name: string;
  slug: string;
  title: string;
  description: string | null;
  fields: LeadFormField[];
  default_country_code: string;
  template_name: string | null;
  template_language: string | null;
  template_params: string[];
  tags: string[];
  success_message: string | null;
  is_active: boolean;
  submission_count: number;
  created_at: string;
  updated_at: string;
}

/** What the public page is allowed to see. */
export type PublicLeadForm = Pick<
  LeadForm,
  'slug' | 'title' | 'description' | 'fields' | 'default_country_code' | 'success_message'
>;

export const MAX_FIELDS = 20;
const MAX_LABEL = 100;
const MAX_ANSWER = 2000;
const MAX_OPTIONS = 30;

export const DEFAULT_FIELDS: LeadFormField[] = [
  { key: 'name', label: 'Full name', type: 'text', required: true },
  { key: 'phone', label: 'WhatsApp number', type: 'phone', required: true },
];

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
}

export function isValidSlug(slug: string): boolean {
  return /^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])$/.test(slug);
}

const KEY_RE = /^[a-z][a-z0-9_]{0,39}$/;

export interface FormInput {
  name: string;
  slug: string;
  title: string;
  description: string | null;
  fields: LeadFormField[];
  default_country_code: string;
  template_name: string | null;
  template_language: string | null;
  template_params: string[];
  tags: string[];
  success_message: string | null;
  is_active: boolean;
}

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; error: string };

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function optStr(v: unknown, max: number): string | null {
  const s = str(v).slice(0, max);
  return s ? s : null;
}

/** Validate a form definition coming from the dashboard. */
export function validateFormInput(raw: unknown): ValidationResult<FormInput> {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'Invalid form data' };
  const b = raw as Record<string, unknown>;

  const name = str(b.name).slice(0, 120);
  if (!name) return { ok: false, error: 'Form name is required' };

  const slug = str(b.slug) || slugify(name);
  if (!isValidSlug(slug)) {
    return {
      ok: false,
      error: 'Link name must be 3-60 lowercase letters, numbers or dashes',
    };
  }

  const title = str(b.title).slice(0, 160) || name;

  if (!Array.isArray(b.fields) || b.fields.length === 0) {
    return { ok: false, error: 'Add at least one field' };
  }
  if (b.fields.length > MAX_FIELDS) {
    return { ok: false, error: `A form can have at most ${MAX_FIELDS} fields` };
  }

  const fields: LeadFormField[] = [];
  const keys = new Set<string>();
  for (const f of b.fields) {
    if (!f || typeof f !== 'object') return { ok: false, error: 'Invalid field' };
    const fr = f as Record<string, unknown>;
    const key = str(fr.key);
    const label = str(fr.label).slice(0, MAX_LABEL);
    const type = fr.type as LeadFieldType;
    if (!KEY_RE.test(key)) return { ok: false, error: `Invalid field key "${key}"` };
    if (keys.has(key)) return { ok: false, error: `Duplicate field key "${key}"` };
    if (!label) return { ok: false, error: 'Every field needs a label' };
    if (!FIELD_TYPES.includes(type)) return { ok: false, error: `Invalid field type for "${label}"` };
    const field: LeadFormField = { key, label, type, required: fr.required === true };
    if (type === 'select') {
      const options = Array.isArray(fr.options)
        ? fr.options.map(str).filter(Boolean).slice(0, MAX_OPTIONS)
        : [];
      if (options.length === 0) return { ok: false, error: `"${label}" needs at least one option` };
      field.options = options;
    }
    keys.add(key);
    fields.push(field);
  }

  const phoneFields = fields.filter((f) => f.type === 'phone');
  if (phoneFields.length !== 1) {
    return { ok: false, error: 'A form needs exactly one WhatsApp number field' };
  }
  phoneFields[0].required = true;

  const default_country_code = str(b.default_country_code).replace(/^\+/, '') || '91';
  if (!/^[0-9]{1,4}$/.test(default_country_code)) {
    return { ok: false, error: 'Country code must be 1-4 digits' };
  }

  const template_name = optStr(b.template_name, 512);
  const template_language = template_name ? optStr(b.template_language, 20) : null;
  const template_params = template_name && Array.isArray(b.template_params)
    ? b.template_params.map(str)
    : [];
  for (const p of template_params) {
    if (!keys.has(p)) {
      return { ok: false, error: 'Every message variable must be filled from a form field' };
    }
  }

  const tags = Array.isArray(b.tags)
    ? [...new Set(b.tags.map(str).filter(Boolean).map((t) => t.slice(0, 50)))].slice(0, 10)
    : [];

  return {
    ok: true,
    value: {
      name,
      slug,
      title,
      description: optStr(b.description, 1000),
      fields,
      default_country_code,
      template_name,
      template_language,
      template_params,
      tags,
      success_message: optStr(b.success_message, 500),
      is_active: b.is_active !== false,
    },
  };
}

/**
 * Turn what a visitor typed into an international number (digits
 * only, no '+'). A number without '+' is treated as local: a leading
 * trunk 0 is dropped and the form's country code is prepended.
 */
export function normalizeLeadPhone(raw: string, countryCode: string): string | null {
  const compact = raw.trim().replace(/[\s().-]/g, '');
  if (!compact) return null;
  if (compact.startsWith('+')) return parseInternationalPhone(compact);
  if (compact.startsWith('00')) return parseInternationalPhone(`+${compact.slice(2)}`);
  const local = compact.replace(/^0+/, '');
  if (!/^\d+$/.test(local)) return null;
  // Already carries the country code (e.g. 919876543210 typed without +).
  if (local.startsWith(countryCode) && local.length > 10) {
    return parseInternationalPhone(`+${local}`);
  }
  return parseInternationalPhone(`+${countryCode}${local}`);
}

export interface CleanSubmission {
  /** Answers keyed by field key; the phone is normalized. */
  data: Record<string, string>;
  phone: string;
  name: string | null;
  email: string | null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Validate a visitor's answers against the form definition. */
export function validateSubmission(
  form: Pick<LeadForm, 'fields' | 'default_country_code'>,
  raw: unknown,
): ValidationResult<CleanSubmission> {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'Invalid submission' };
  const answers = raw as Record<string, unknown>;
  const data: Record<string, string> = {};
  let phone: string | null = null;

  for (const f of form.fields) {
    const value = str(answers[f.key]).slice(0, MAX_ANSWER);
    if (!value) {
      if (f.required) return { ok: false, error: `${f.label} is required` };
      continue;
    }
    if (f.type === 'phone') {
      phone = normalizeLeadPhone(value, form.default_country_code);
      if (!phone) return { ok: false, error: `Please enter a valid ${f.label}` };
      data[f.key] = `+${phone}`;
      continue;
    }
    if (f.type === 'email' && !EMAIL_RE.test(value)) {
      return { ok: false, error: `Please enter a valid ${f.label}` };
    }
    if (f.type === 'select' && !(f.options ?? []).includes(value)) {
      return { ok: false, error: `Please choose a valid ${f.label}` };
    }
    data[f.key] = value;
  }

  if (!phone) return { ok: false, error: 'WhatsApp number is required' };

  const nameField =
    form.fields.find((f) => f.key === 'name') ??
    form.fields.find((f) => f.type === 'text' && /name/i.test(f.label));
  const emailField = form.fields.find((f) => f.type === 'email');

  return {
    ok: true,
    value: {
      data,
      phone,
      name: nameField ? data[nameField.key] ?? null : null,
      email: emailField ? data[emailField.key] ?? null : null,
    },
  };
}

/** Values for the template's {{1}}, {{2}}… taken from the answers. */
export function templateParamValues(params: string[], data: Record<string, string>): string[] {
  return params.map((key) => data[key] || '-');
}

/** Number of {{n}} variables in a template body. */
export function countTemplateVariables(body: string | null | undefined): number {
  if (!body) return 0;
  let max = 0;
  for (const m of body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)) {
    max = Math.max(max, Number(m[1]));
  }
  return max;
}

export function toPublicForm(form: LeadForm): PublicLeadForm {
  return {
    slug: form.slug,
    title: form.title,
    description: form.description,
    fields: form.fields,
    default_country_code: form.default_country_code,
    success_message: form.success_message,
  };
}
