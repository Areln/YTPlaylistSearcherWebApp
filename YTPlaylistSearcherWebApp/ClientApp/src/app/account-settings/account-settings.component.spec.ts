import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { Subject, of } from 'rxjs';
import { AppModule } from '../app.module';
import { AuthGuard } from '../AuthGuard';
import { ConnectionStateService } from '../services/connection-state.service';
import { AppearanceService } from '../services/appearance.service';
import { AccountSettingsComponent } from './account-settings.component';

describe('AccountSettingsComponent', () => {
  let fixture: ComponentFixture<AccountSettingsComponent>;
  let params: Subject<ReturnType<typeof convertToParamMap>>;
  let disconnect: jasmine.Spy;

  beforeEach(() => {
    params = new Subject();
    disconnect = jasmine.createSpy('disconnect').and.resolveTo(true);
    TestBed.configureTestingModule({ imports: [AppModule], providers: [
      { provide: AuthGuard, useValue: { session: signal({ userName: 'example' }) } },
      { provide: ActivatedRoute, useValue: { queryParamMap: params } },
      { provide: ConnectionStateService, useValue: {
        state: signal({ kind: 'ready', status: { enabled: true, linked: false, connected: true } }),
        busy: signal(false), load: async () => {}, disconnect
      } }
    ] });
    fixture = TestBed.createComponent(AccountSettingsComponent);
  });

  it('describes saved authorization separately from Google sign-in linking', () => {
    params.next(convertToParamMap({ section: 'connections' }));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Authorization saved');
    expect(fixture.nativeElement.textContent).toContain('Link Google sign-in');
  });

  it('requires confirmation before asking the service to disconnect', async () => {
    fixture.detectChanges();
    const dialog = TestBed.inject(MatDialog);
    const open = spyOn(dialog, 'open').and.returnValue({ afterClosed: () => of(false) } as never);
    fixture.componentInstance.confirmDisconnect();
    expect(disconnect).not.toHaveBeenCalled();
    open.and.returnValue({ afterClosed: () => of(true) } as never);
    fixture.componentInstance.confirmDisconnect();
    await fixture.whenStable();
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(fixture.componentInstance.disconnected()).toBeTrue();
  });

  it('uses the same preference source for the account page and application theme', () => {
    params.next(convertToParamMap({ section: 'appearance' }));
    const appearance = TestBed.inject(AppearanceService);
    const previous = appearance.preference();
    appearance.setPreference('dark');
    fixture.detectChanges();
    const select = fixture.nativeElement.querySelector('select') as HTMLSelectElement;
    expect(select.value).toBe('dark');
    select.value = 'light';
    select.dispatchEvent(new Event('change'));
    expect(appearance.preference()).toBe('light');
    appearance.setPreference(previous);
  });
});
