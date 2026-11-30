import { Component, DestroyRef, TemplateRef, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute } from '@angular/router';
import { AuthGuard } from '../AuthGuard';
import { apiError } from '../services/api-error';
import { AppearanceService } from '../services/appearance.service';
import { ConnectionStateService, connectionNotice } from '../services/connection-state.service';

@Component({
  standalone: false,
  selector: 'app-account-settings',
  templateUrl: './account-settings.component.html',
  styleUrls: ['./account-settings.component.css']
})
export class AccountSettingsComponent {
  private readonly auth = inject(AuthGuard);
  private readonly dialog = inject(MatDialog);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly disconnectTemplate = viewChild.required<TemplateRef<unknown>>('disconnectConfirmation');

  readonly session = this.auth.session;
  readonly appearance = inject(AppearanceService);
  readonly connections = inject(ConnectionStateService);
  readonly section = signal<'account' | 'connections' | 'appearance'>('account');
  readonly callback = signal<string | null>(null);
  readonly error = signal('');
  readonly disconnected = signal(false);
  readonly confirming = signal(false);
  readonly connectionNotice = connectionNotice;

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(params => {
      const section = params.get('section');
      this.section.set(section === 'connections' || section === 'appearance' ? section : 'account');
      this.callback.set(params.get('google'));
      if (this.section() === 'connections') void this.connections.load();
    });
  }

  async authorize(action: 'link' | 'youtube') {
    this.error.set('');
    this.disconnected.set(false);
    this.callback.set(null);
    try { await this.connections.authorize(action, 'settings'); }
    catch (error) { this.error.set(apiError(error, 'Could not start Google authorization. Try again.').message); }
  }

  confirmDisconnect(): void {
    if (this.confirming() || this.connections.busy()) return;
    const session = this.session();
    this.confirming.set(true);
    this.dialog.open(this.disconnectTemplate(), {
      ariaLabelledBy: 'disconnect-youtube-title', width: '28rem', maxWidth: 'calc(100vw - 2rem)',
      autoFocus: 'first-tabbable'
    }).afterClosed().pipe(takeUntilDestroyed(this.destroyRef)).subscribe((confirmed: boolean | undefined) => {
      this.confirming.set(false);
      if (confirmed === true && this.session() === session) void this.disconnect();
    });
  }

  private async disconnect(): Promise<void> {
    this.error.set('');
    this.callback.set(null);
    this.disconnected.set(false);
    try { this.disconnected.set(await this.connections.disconnect()); }
    catch (error) { this.error.set(apiError(error, 'Could not disconnect YouTube. Check your connection status and try again.').message); }
  }
}
