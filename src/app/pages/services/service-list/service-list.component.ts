import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { marker as _ } from '@biesbjerg/ngx-translate-extract-marker';
import { environment } from '@env';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { ApiService, SpinnerComponent, resolveMediaUrl } from '@shared';
import { ConfirmationService } from 'primeng/api';
import { ButtonModule } from 'primeng/button';
import { CardModule } from 'primeng/card';
import { DividerModule } from 'primeng/divider';
import { ToggleSwitchModule } from 'primeng/toggleswitch';
import { finalize, map } from 'rxjs';
import { AdminService, displayName, toAdminService } from '../service.types';

/**
 * Admin → Services: the treatments on the website, in order. Order, show/hide and delete save
 * straight away; the text is edited on each service's own page.
 */
@Component({
  selector: 'app-service-list',
  standalone: true,
  templateUrl: './service-list.component.html',
  styles: `
    .service-thumb {
      width: 5.5rem;
      height: 4rem;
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
    ToggleSwitchModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export default class ServiceListComponent {
  #api = inject(ApiService);
  #translate = inject(TranslateService);
  #confirm = inject(ConfirmationService);
  #destroyRef = inject(DestroyRef);

  loading = signal(true);
  loadFailed = signal(false);
  /** Id of the service being saved (order, visibility or delete), to disable its buttons. */
  busy = signal<number | 'order' | null>(null);
  services = signal<AdminService[]>([]);

  readonly siteUrl = environment.Domain_URL.replace(/\/$/, '');

  ngOnInit() {
    this.load();
  }

  load() {
    this.loading.set(true);
    this.loadFailed.set(false);
    this.#api
      .request('get', 'clinic-services/list')
      .pipe(
        map(({ data }: any) => (Array.isArray(data) ? data : []).map(toAdminService)),
        takeUntilDestroyed(this.#destroyRef),
      )
      .subscribe({
        next: (services) => {
          this.services.set(services);
          this.loading.set(false);
        },
        error: () => {
          this.loadFailed.set(true);
          this.loading.set(false);
        },
      });
  }

  name(service: AdminService) {
    return displayName(service);
  }

  mediaUrl(path: string | null) {
    return resolveMediaUrl(path);
  }

  move(index: number, step: -1 | 1) {
    const list = [...this.services()];
    const target = index + step;
    if (this.busy() || target < 0 || target >= list.length) return;
    [list[index], list[target]] = [list[target], list[index]];
    const previous = this.services();
    this.services.set(list);
    this.busy.set('order');
    this.#api
      .request('put', 'clinic-services/reorder', { ids: list.map((s) => s.id) })
      .pipe(
        finalize(() => this.busy.set(null)),
        takeUntilDestroyed(this.#destroyRef),
      )
      .subscribe({ error: () => this.services.set(previous) });
  }

  setActive(service: AdminService, isActive: boolean) {
    this.busy.set(service.id);
    this.#api
      .request('put', 'clinic-services/set-active', { id: service.id, is_active: isActive })
      .pipe(
        finalize(() => this.busy.set(null)),
        takeUntilDestroyed(this.#destroyRef),
      )
      .subscribe({
        next: () => this.#patch(service.id, { is_active: isActive }),
        // Put the switch back.
        error: () => this.#patch(service.id, { is_active: !isActive }),
      });
  }

  remove(service: AdminService) {
    const t = (key: string, params?: object) => this.#translate.instant(key, params);
    this.#confirm.confirm({
      key: 'globalConfirmDialogKey',
      header: t(_('delete service')),
      message: t(
        _('delete “{{name}}”? its page will show “page not found” and it disappears from the footer.'),
        { name: this.name(service) },
      ),
      accept: () => {
        this.busy.set(service.id);
        this.#api
          .request('delete', `clinic-services/delete/${service.id}`)
          .pipe(
            finalize(() => this.busy.set(null)),
            takeUntilDestroyed(this.#destroyRef),
          )
          .subscribe(() =>
            this.services.update((list) => list.filter((s) => s.id !== service.id)),
          );
      },
    });
  }

  #patch(id: number, changes: Partial<AdminService>) {
    this.services.update((list) => list.map((s) => (s.id === id ? { ...s, ...changes } : s)));
  }
}
