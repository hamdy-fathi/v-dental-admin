import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { marker as _ } from '@biesbjerg/ngx-translate-extract-marker';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { ApiService, SpinnerComponent, resolveMediaUrl } from '@shared';
import { ButtonModule } from 'primeng/button';
import { CardModule } from 'primeng/card';
import { DividerModule } from 'primeng/divider';
import { InputTextModule } from 'primeng/inputtext';
import { SelectModule } from 'primeng/select';
import { TextareaModule } from 'primeng/textarea';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import {
  catchError,
  concatMap,
  finalize,
  forkJoin,
  from,
  map,
  of,
  toArray,
} from 'rxjs';

type Lang = 'en' | 'ar';

type GalleryPhoto = {
  image: string;
  caption_en: string;
  caption_ar: string;
  area: string | null;
  branch: string | null;
};

/** The upload endpoint takes at most 10 files per request, 10 MB each (before WebP compression). */
const UPLOAD_BATCH = 10;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Homepage "Inside the clinic" gallery: show/hide, section title and subtitle per language, and the
 * photos (shared by both languages, each with an English and an Arabic caption).
 */
@Component({
  selector: 'app-section-gallery',
  standalone: true,
  templateUrl: './section-gallery.component.html',
  styles: `
    .gallery-drop {
      border: 2px dashed var(--p-primary-300, #a5b4fc);
      transition: background-color 0.15s, border-color 0.15s;
    }
    .gallery-drop.is-dragging,
    .gallery-drop:hover {
      background: var(--p-primary-50, #eef2ff);
      border-color: var(--p-primary-color, #6366f1);
    }
    .gallery-thumb {
      width: 8rem;
      height: 6rem;
      object-fit: cover;
      flex: none;
    }
  `,
  imports: [
    FormsModule,
    TranslateModule,
    SpinnerComponent,
    ButtonModule,
    CardModule,
    DividerModule,
    InputTextModule,
    SelectModule,
    TextareaModule,
    ToggleSwitchModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export default class SectionGalleryComponent {
  #api = inject(ApiService);
  #translate = inject(TranslateService);
  #destroyRef = inject(DestroyRef);

  loading = signal(true);
  loadFailed = signal(false);
  saving = signal(false);
  /** Number of files currently uploading. */
  uploading = signal(0);
  dragging = signal(false);
  /** Files that were not uploaded (wrong type, too large or failed), to tell the user. */
  skipped = signal<string[]>([]);

  readonly languages: Lang[] = ['en', 'ar'];
  isActive = true;
  text: Record<Lang, { title: string; subtitle: string }> = {
    en: { title: '', subtitle: '' },
    ar: { title: '', subtitle: '' },
  };
  photos = signal<GalleryPhoto[]>([]);
  #languageIds: Record<Lang, number> = { en: 1, ar: 2 };

  // Same text the website uses when these are left empty.
  defaults: Record<Lang, { title: string; subtitle: string }> = {
    en: {
      title: 'Take a look around before your visit',
      subtitle:
        'Our reception, waiting areas and treatment rooms in New Cairo and Nasr City.',
    },
    ar: {
      title: 'تعرّف على العيادة قبل زيارتك',
      subtitle:
        'الاستقبال ومناطق الانتظار وغرف العلاج في فرعي التجمع الخامس ومدينة نصر.',
    },
  };

  areaOptions: Array<{ label: string; value: string }> = [];
  branchOptions: Array<{ label: string; value: string }> = [];

  ngOnInit() {
    const t = (key: string) => this.#translate.instant(key);
    // Values must match the backend (GALLERY_AREAS / GALLERY_BRANCHES) and the website filters.
    this.areaOptions = [
      { label: t(_('reception & waiting')), value: 'reception' },
      { label: t(_('treatment rooms')), value: 'rooms' },
      { label: t(_('entrance')), value: 'entrance' },
      { label: t(_('our team')), value: 'team' },
      { label: t(_('equipment')), value: 'equipment' },
    ];
    this.branchOptions = [
      { label: t(_('both branches')), value: 'both' },
      { label: t(_('new cairo')), value: 'new-cairo' },
      { label: t(_('nasr city')), value: 'nasr-city' },
    ];
    this.load();
  }

  load() {
    this.loading.set(true);
    this.loadFailed.set(false);
    forkJoin({
      languages: this.#api.request('post', 'language/index', {}).pipe(
        map(({ data }: any) => (data?.data ?? []) as Array<{ id: number; name: string }>),
        catchError(() => of([])),
      ),
      gallery: this.#api
        .request('post', 'section-gallery/index', {})
        .pipe(map(({ data }: any) => data)),
    })
      .pipe(takeUntilDestroyed(this.#destroyRef))
      .subscribe({
        next: ({ languages, gallery }) => {
          for (const lang of ['en', 'ar'] as Lang[]) {
            const id = languages.find((l) => l.name === lang)?.id;
            if (id) this.#languageIds[lang] = id;
            const content = (gallery?.content ?? []).find(
              (c: any) => c.language_id === this.#languageIds[lang],
            );
            this.text[lang] = {
              title: content?.title ?? '',
              subtitle: content?.subtitle ?? '',
            };
          }
          this.isActive = gallery?.is_active ?? true;
          this.photos.set(
            (gallery?.photos ?? []).map((p: any) => ({
              image: p.image,
              caption_en: p.caption_en ?? '',
              caption_ar: p.caption_ar ?? '',
              area: p.area ?? null,
              branch: p.branch ?? null,
            })),
          );
          this.loading.set(false);
        },
        error: () => {
          this.loadFailed.set(true);
          this.loading.set(false);
        },
      });
  }

  mediaUrl(path: string) {
    return resolveMediaUrl(path);
  }

  onDrop(event: DragEvent) {
    event.preventDefault();
    this.dragging.set(false);
    this.upload(event.dataTransfer?.files ?? null);
  }

  upload(fileList: FileList | null) {
    const all = Array.from(fileList ?? []);
    const files = all.filter((f) => IMAGE_TYPES.includes(f.type) && f.size <= MAX_FILE_BYTES);
    this.skipped.set(all.filter((f) => !files.includes(f)).map((f) => f.name));
    if (!files.length) return;

    const batches: File[][] = [];
    for (let i = 0; i < files.length; i += UPLOAD_BATCH) {
      batches.push(files.slice(i, i + UPLOAD_BATCH));
    }

    this.uploading.set(files.length);
    from(batches)
      .pipe(
        concatMap((batch) => {
          const body = new FormData();
          batch.forEach((file) => body.append('files', file));
          return this.#api.request<FormData, any>('post', 'global-media/upload', body).pipe(
            map((res) => (res?.data ?? []) as Array<{ name: string }>),
            catchError(() => {
              this.skipped.update((names) => [...names, ...batch.map((f) => f.name)]);
              return of([] as Array<{ name: string }>);
            }),
          );
        }),
        toArray(),
        finalize(() => this.uploading.set(0)),
        takeUntilDestroyed(this.#destroyRef),
      )
      .subscribe((results) => {
        const added = results.flat().map((file) => ({
          image: file.name,
          caption_en: '',
          caption_ar: '',
          area: null,
          branch: null,
        }));
        this.photos.update((list) => [...list, ...added]);
      });
  }

  move(index: number, step: -1 | 1) {
    this.photos.update((list) => {
      const next = [...list];
      const target = index + step;
      if (target < 0 || target >= next.length) return list;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  remove(index: number) {
    this.photos.update((list) => list.filter((_, i) => i !== index));
  }

  save() {
    if (this.uploading() || this.saving()) return;
    const clean = (value?: string | null) => value?.trim() || null;
    const body = {
      is_active: this.isActive,
      content: (['en', 'ar'] as Lang[]).map((lang) => ({
        language_id: this.#languageIds[lang],
        title: clean(this.text[lang].title),
        subtitle: clean(this.text[lang].subtitle),
      })),
      photos: this.photos().map((p) => ({
        image: p.image,
        caption_en: clean(p.caption_en),
        caption_ar: clean(p.caption_ar),
        area: p.area || null,
        branch: p.branch || null,
      })),
    };
    this.saving.set(true);
    this.#api
      .request('put', 'section-gallery/update', body)
      .pipe(
        finalize(() => this.saving.set(false)),
        takeUntilDestroyed(this.#destroyRef),
      )
      .subscribe();
  }
}
