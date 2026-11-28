import { ChangeDetectionStrategy, Component } from '@angular/core';
import { AuthGuard } from './AuthGuard';

@Component({
  standalone: false,
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-root',
  templateUrl: './app.component.html'
})
export class AppComponent {
  title = 'app';

  constructor(private auth: AuthGuard) {}

  isLoggedIn() {
    return this.auth.session() !== null;
  }
}
