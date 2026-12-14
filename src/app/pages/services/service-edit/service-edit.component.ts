import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { marker as _ } from '@biesbjerg/ngx-translate-extract-marker';
import { environment } from '@env';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { ApiService, SpinnerComponent, resolveMediaUrl } from '@shared';
import { ConfirmationService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { CardModule } from 'primeng/card';
import { DividerModule } from 'primeng/divider';
import { InputTextModule } from 'primeng/inputtext';
import { MultiSelectModule } from 'primeng/multiselect';
import { TabsModule } from 'primeng/tabs';
import { TextareaModule } from 'primeng/textarea';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { catchError, finalize, forkJoin, map, of } from 'rxjs';
import {
  AdminService,
  LIMITS,
  Lang,
  SLUG_PATTERN,
  ServiceText,
  emptyText,
  toAdminService,
} from '../service.types';

type BlogOption = { label: string; value: string };

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/** "Dental Implants & All-on-4" → "dental-implants-and-all-on-4". */
function slugify(name: string) {
  return name
    .toLowerCase()
    .replace(/&/g, ' and ')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/, '');
}

const splitWords = (value: string) =>
  value
    .split(/[,،\n]/)
    .map((word) => word.trim())
    .filter(Boolean);

/**
 * Admin → Services → one service: its address, photo and visibility, the English and Arabic text
 * for its card and page, and what it links to (guide articles, doctors, before & after cases).
 */
@Component({
  selector: 'app-service-edit',
  standalone: true,
  templateUrl: './service-edit.component.html',
  styles: `
    .service-photo {
      width: 12rem;
      height: 8rem;
      object-fit: cover;
      flex: none;
    }
  `,
  imports: [
    FormsModule,
    RouterLink,
    TranslateModule,
    SpinnerComponent,
    ButtonModule,
    CardModule,
    DividerModule,
    InputTextModule,
    MultiSelectModule,
    TabsModule,
    TextareaModule,
    ToggleSwitchModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export default class ServiceEditComponent {
  #api = inject(ApiService);
  #translate = inject(TranslateService);
  #confirm = inject(ConfirmationService);
  #route = inject(ActivatedRoute);
  #router = inject(Router);
  #destroyRef = inject(DestroyRef);

  loading = signal(true);
  loadFailed = signal(false);
  saving = signal(false);
  uploading = signal(false);
  /** Name of a photo that was not uploaded (wrong type, too large or failed). */
  uploadFailed = signal('');
  /** Set when Save was pressed with fields that need fixing. */
  showErrors = signal(false);
  /** The address is already used by another service (from the server). */
  slugTaken = signal(false);
  tab = signal<Lang>('en');
  image = signal<string | null>(null);

  readonly languages: Lang[] = ['en', 'ar'];
  readonly limits = LIMITS;
  readonly siteUrl = environment.Domain_URL.replace(/\/$/, '');

  /** Null for a new service. */
  id: number | null = null;
  slug = '';
  /** Once the address is typed by hand, the English name no longer fills it. */
  slugEdited = false;
  isActive = true;
  content: Record<Lang, ServiceText> = { en: emptyText(), ar: emptyText() };
  doctorKeywords = '';
  caseKeywords = '';
  blogSlugs: string[] = [];
  blogOptions: BlogOption[] = [];
  #languageIds: Record<Lang, number> = { en: 1, ar: 2 };
  /** The form as last loaded or saved, to tell whether there are unsaved changes. */
  #saved = '';

  /** What the website shows when a field is left empty. */
  readonly bookDefault: Record<Lang, string> = {
    en: 'Book on WhatsApp',
    ar: 'احجز عبر واتساب',
  };

  get isNew() {
    return this.id === null;
  }

  ngOnInit() {
    const param = this.#route.snapshot.paramMap.get('id');
    this.id = param === null ? null : Number(param);
    this.load();
  }

  load() {
    if (this.id !== null && !(this.id > 0)) {
      this.loadFailed.set(true);
      this.loading.set(false);
      return;
    }
    this.loading.set(true);
    this.loadFailed.set(false);
    forkJoin({
      languages: this.#api.request('post', 'language/index', {}).pipe(
        map(({ data }: any) => (data?.data ?? []) as Array<{ id: number; name: string }>),
        catchError(() => of([])),
      ),
      blogs: this.#api.request('get', 'clinic-services/blog-options').pipe(
        map(({ data }: any) => (Array.isArray(data) ? data : []) as any[]),
        catchError(() => of([])),
      ),
      service: this.id === null
        ? of(null)
        : this.#api
            .request('get', `clinic-services/show/${this.id}`)
            .pipe(map(({ data }: any) => toAdminService(data))),
    })
      .pipe(takeUntilDestroyed(this.#destroyRef))
      .subscribe({
        next: ({ languages, blogs, service }) => {
          for (const lang of this.languages) {
            const id = languages.find((l) => l.name === lang)?.id;
            if (id) this.#languageIds[lang] = id;
          }
          this.#apply(service);
          this.#buildBlogOptions(blogs);
          this.loading.set(false);
        },
        error: () => {
          this.loadFailed.set(true);
          this.loading.set(false);
        },
      });
  }

  #apply(service: AdminService | null) {
    this.slug = service?.slug ?? '';
    this.slugEdited = false;
    this.isActive = service?.is_active ?? true;
    this.image.set(service?.image ?? null);
    this.content = {
      en: service?.content.en ?? emptyText(),
      ar: service?.content.ar ?? emptyText(),
    };
    this.doctorKeywords = (service?.doctor_keywords ?? []).join(', ');
    this.caseKeywords = (service?.case_keywords ?? []).join(', ');
    this.blogSlugs = [...(service?.blog_slugs ?? [])];
    this.showErrors.set(false);
    this.slugTaken.set(false);
    this.#saved = this.#snapshot();
  }

  #buildBlogOptions(blogs: any[]) {
    const t = (key: string) => this.#translate.instant(key);
    const titleIn = (blog: any, lang: Lang) =>
      (blog.titles ?? []).find((x: any) => x.language_id === this.#languageIds[lang])?.title ?? '';
    const options: BlogOption[] = blogs
      .filter((blog) => blog?.slug)
      .map((blog) => {
        const title = titleIn(blog, 'en') || titleIn(blog, 'ar') || blog.slug;
        return {
          value: blog.slug,
          label: blog.published ? title : `${title} (${t(_('not published'))})`,
        };
      });
    // Keep links to posts that are gone, so saving doesn't drop them silently.
    for (const slug of this.blogSlugs) {
      if (!options.some((o) => o.value === slug)) {
        options.push({ value: slug, label: `${slug} (${t(_('article not found'))})` });
      }
    }
    this.blogOptions = options;
  }

  mediaUrl(path: string | null) {
    return resolveMediaUrl(path);
  }

  pageUrl() {
    return `${this.siteUrl}/services/${this.slug}`;
  }

  onEnglishName() {
    if (this.isNew && !this.slugEdited) this.slug = slugify(this.content.en.name);
  }

  onSlugInput() {
    this.slugEdited = true;
    this.slugTaken.set(false);
  }

  uploadImage(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;
    this.uploadFailed.set('');
    if (!IMAGE_TYPES.includes(file.type) || file.size > MAX_FILE_BYTES) {
      this.uploadFailed.set(file.name);
      return;
    }
    const body = new FormData();
    body.append('files', file);
    this.uploading.set(true);
    this.#api
      .request<FormData, any>('post', 'global-media/upload', body)
      .pipe(
        map((res) => (res?.data?.[0]?.name as string | undefined) ?? null),
        finalize(() => this.uploading.set(false)),
        takeUntilDestroyed(this.#destroyRef),
      )
      .subscribe({
        next: (name) => (name ? this.image.set(name) : this.uploadFailed.set(file.name)),
        error: () => this.uploadFailed.set(file.name),
      });
  }

  // Lists inside one language: "who it's for" points, steps and questions.

  addPoint(lang: Lang) {
    if (this.content[lang].good_for.length < LIMITS.goodFor) this.content[lang].good_for.push('');
  }

  addStep(lang: Lang) {
    if (this.content[lang].steps.length < LIMITS.steps) {
      this.content[lang].steps.push({ title: '', text: '' });
    }
  }

  addFaq(lang: Lang) {
    if (this.content[lang].faqs.length < LIMITS.faqs) {
      this.content[lang].faqs.push({ question: '', answer: '' });
    }
  }

  move<T>(list: T[], index: number, step: -1 | 1) {
    const target = index + step;
    if (target < 0 || target >= list.length) return;
    [list[index], list[target]] = [list[target], list[index]];
  }

  removeAt<T>(list: T[], index: number) {
    list.splice(index, 1);
  }

  // Checks before saving.

  nameMissing() {
    return !this.content.en.name.trim() && !this.content.ar.name.trim();
  }

  slugProblem(): string | null {
    if (!this.isNew) return null;
    const slug = this.slug.trim();
    if (!slug) return _('enter the page address.');
    if (!SLUG_PATTERN.test(slug) || slug.length > 80) {
      return _('use lower-case english letters, numbers and single hyphens, e.g. gum-treatment.');
    }
    if (this.slugTaken()) return _('another service already uses this address.');
    return null;
  }

  faqIncomplete(lang: Lang, index: number) {
    const faq = this.content[lang].faqs[index];
    return !!faq && !faq.question.trim() !== !faq.answer.trim();
  }

  stepUntitled(lang: Lang, index: number) {
    const step = this.content[lang].steps[index];
    return !!step && !step.title.trim() && !!step.text.trim();
  }

  langHasProblems(lang: Lang) {
    return (
      this.nameMissing() ||
      this.content[lang].faqs.some((_f, i) => this.faqIncomplete(lang, i)) ||
      this.content[lang].steps.some((_s, i) => this.stepUntitled(lang, i))
    );
  }

  hasProblems() {
    return !!this.slugProblem() || this.languages.some((lang) => this.langHasProblems(lang));
  }

  isDirty() {
    return this.#snapshot() !== this.#saved;
  }

  #snapshot() {
    return JSON.stringify([
      this.slug,
      this.isActive,
      this.image(),
      this.content,
      this.doctorKeywords,
      this.caseKeywords,
      this.blogSlugs,
    ]);
  }

  /** Back to the list, asking first if there are unsaved changes. */
  leave() {
    if (!this.isDirty()) {
      this.#router.navigate(['/services']);
      return;
    }
    const t = (key: string) => this.#translate.instant(key);
    this.#confirm.confirm({
      key: 'globalConfirmDialogKey',
      header: t(_('unsaved changes')),
      message: t(_('leave without saving? your changes to this service will be lost.')),
      accept: () => this.#router.navigate(['/services']),
    });
  }

  save() {
    if (this.saving() || this.uploading()) return;
    if (this.hasProblems()) {
      this.showErrors.set(true);
      if (!this.slugProblem() && !this.langHasProblems(this.tab())) {
        this.tab.set(this.languages.find((lang) => this.langHasProblems(lang)) ?? this.tab());
      }
      return;
    }
    this.showErrors.set(false);
    const clean = (value: string) => value.trim();
    const cleanText = (text: ServiceText): ServiceText => ({
      name: clean(text.name),
      summary: clean(text.summary),
      short: clean(text.short),
      book: clean(text.book),
      description: clean(text.description),
      good_for: text.good_for.map(clean).filter(Boolean),
      h1: clean(text.h1),
      lead: clean(text.lead),
      steps: text.steps
        .map((s) => ({ title: clean(s.title), text: clean(s.text) }))
        .filter((s) => s.title || s.text),
      faqs: text.faqs
        .map((f) => ({ question: clean(f.question), answer: clean(f.answer) }))
        .filter((f) => f.question || f.answer),
      seo_title: clean(text.seo_title),
      seo_description: clean(text.seo_description),
    });
    const body = {
      is_active: this.isActive,
      image: this.image() || null,
      content: { en: cleanText(this.content.en), ar: cleanText(this.content.ar) },
      doctor_keywords: splitWords(this.doctorKeywords),
      case_keywords: splitWords(this.caseKeywords),
      blog_slugs: this.blogSlugs,
    };
    const request = this.isNew
      ? this.#api.request('post', 'clinic-services/store', { ...body, slug: this.slug.trim() })
      : this.#api.request('put', 'clinic-services/update', { ...body, id: this.id });
    this.saving.set(true);
    request
      .pipe(
        finalize(() => this.saving.set(false)),
        takeUntilDestroyed(this.#destroyRef),
      )
      .subscribe({
        next: ({ data }: any) => {
          const saved = toAdminService(data);
          if (this.isNew) {
            this.#saved = this.#snapshot();
            this.#router.navigate(['/services', saved.id], { replaceUrl: true });
          } else {
            this.#apply(saved);
          }
        },
        error: (error) => {
          if (error?.status === 409) {
            this.slugTaken.set(true);
            this.showErrors.set(true);
          }
        },
      });
  }
}
