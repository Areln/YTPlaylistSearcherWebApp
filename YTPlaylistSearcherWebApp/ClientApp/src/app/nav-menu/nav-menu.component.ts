import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { Router } from '@angular/router';
import { AuthGuard } from '../AuthGuard';

@Component({
  standalone: false,
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-nav-menu',
  templateUrl: './nav-menu.component.html',
  styleUrls: ['./nav-menu.component.css']
})
export class NavMenuComponent {

  @Input() isLoggedIn!: boolean;

  signingOut = false;
  logoutError = '';

  constructor(private router: Router, private auth: AuthGuard) {}

  public async logout() {
    if (this.signingOut) return;
    this.signingOut = true;
    this.logoutError = '';
    try {
      if (await this.auth.signOut()) {
        await this.router.navigate(['/loggedout']);
      } else {
        this.logoutError = 'Could not log out. Try again.';
      }
    } finally {
      this.signingOut = false;
    }
  }

}
