export type Lang = 'en' | 'ar';

export type ServiceStep = { title: string; text: string };
export type ServiceFaq = { question: string; answer: string };

/** One language's text for a treatment. Must match ServiceText in the backend. */
export type ServiceText = {
  name: string;
  summary: string;
  short: string;
  book: string;
  description: string;
  good_for: string[];
  h1: string;
  lead: string;
  steps: ServiceStep[];
  faqs: ServiceFaq[];
  seo_title: string;
  seo_description: string;
};

export type AdminService = {
  id: number;
  slug: string;
  sort_order: number;
  is_active: boolean;
  image: string | null;
  content: Record<Lang, ServiceText>;
  doctor_keywords: string[];
  case_keywords: string[];
  blog_slugs: string[];
};

/** Lower-case words joined by single hyphens, as the backend requires. */
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** Limits; they must match the backend's DTO. */
export const LIMITS = {
  goodFor: 8,
  steps: 10,
  faqs: 12,
};

const text = (value: unknown) => (typeof value === 'string' ? value : '');
const list = (value: unknown) =>
  Array.isArray(value) ? value.filter((v) => typeof v === 'string') : [];

export function emptyText(): ServiceText {
  return {
    name: '',
    summary: '',
    short: '',
    book: '',
    description: '',
    good_for: [],
    h1: '',
    lead: '',
    steps: [],
    faqs: [],
    seo_title: '',
    seo_description: '',
  };
}

export function toServiceText(value: any): ServiceText {
  return {
    name: text(value?.name),
    summary: text(value?.summary),
    short: text(value?.short),
    book: text(value?.book),
    description: text(value?.description),
    good_for: list(value?.good_for),
    h1: text(value?.h1),
    lead: text(value?.lead),
    steps: (Array.isArray(value?.steps) ? value.steps : []).map((s: any) => ({
      title: text(s?.title),
      text: text(s?.text),
    })),
    faqs: (Array.isArray(value?.faqs) ? value.faqs : []).map((f: any) => ({
      question: text(f?.question),
      answer: text(f?.answer),
    })),
    seo_title: text(value?.seo_title),
    seo_description: text(value?.seo_description),
  };
}

export function toAdminService(value: any): AdminService {
  return {
    id: Number(value?.id),
    slug: text(value?.slug),
    sort_order: Number(value?.sort_order ?? 0),
    is_active: value?.is_active !== false,
    image: text(value?.image) || null,
    content: {
      en: toServiceText(value?.content?.en),
      ar: toServiceText(value?.content?.ar),
    },
    doctor_keywords: list(value?.doctor_keywords),
    case_keywords: list(value?.case_keywords),
    blog_slugs: list(value?.blog_slugs),
  };
}

/** The name to show in lists: English, else Arabic. */
export function displayName(service: Pick<AdminService, 'content'>) {
  return service.content.en.name.trim() || service.content.ar.name.trim();
}
