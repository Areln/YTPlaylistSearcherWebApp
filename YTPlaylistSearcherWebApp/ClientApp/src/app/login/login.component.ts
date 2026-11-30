import { apiError } from '../services/api-error';
import { ChangeDetectionStrategy, Component, OnInit } from '@angular/core';
import { AbstractControl, FormBuilder, FormGroup, ValidationErrors, ValidatorFn } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { PlaylistService } from '../services/PlaylistService';
import { AuthGuard, BrowserSession } from '../AuthGuard';
import { YouTubeService } from '../services/youtube.service';

@Component({
  standalone: false,
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-login',
  templateUrl: './login.component.html',
  styleUrls: ['./login.component.css']
})
export class LoginComponent implements OnInit {

  isLoading = false;
  errorMessage: string | null = null;
  googleAvailable = false;
  loginForm!: FormGroup;
  registerForm!: FormGroup;


  constructor(
    private formBuilder: FormBuilder,
    private router: Router,
    private _playlistService: PlaylistService,
    private authguard: AuthGuard,
    private youtube: YouTubeService,
    private route: ActivatedRoute) {


    this.loginForm = formBuilder.group({
      email: [''],
      password: [''],
    });

    this.registerForm = formBuilder.group({
      username: [''],
      email: [''],
      password: [''],
      confirmPassword: [''],
    }, { validators: PasswordInputsMatch });

  }

  async ngOnInit() {
    const status = this.route.snapshot.queryParamMap.get('google');
    if (this.route.snapshot.queryParamMap.get('reason') === 'session-expired') {
      this.errorMessage = 'Your session expired. Sign in again to continue.';
    } else if (status === 'link-required') {
      this.errorMessage = 'Sign in with your existing account, then link Google from My Playlists.';
    } else if (status) {
      this.errorMessage = 'Google sign-in did not finish. Try again.';
    }
    try {
      this.googleAvailable = (await this.youtube.available()).enabled;
    } catch {
      this.googleAvailable = false;
    }
  }

  async signInWithGoogle() {
    if (this.isLoading) return;
    this.isLoading = true;
    this.errorMessage = null;
    try {
      await this.youtube.authorize('signin');
    } catch (error) {
      this.errorMessage = apiError(error, 'Could not start Google sign-in. Try again.').message;
      this.isLoading = false;
    }
  }

  public submitLogin() {
    if (this.loginForm.invalid || this.isLoading) {
      return;
    }
    this.errorMessage = null;
    this.isLoading = true;
    this._playlistService.SubmitLogin({
      UserName: this.loginForm.controls.email.value,
      Password: this.loginForm.controls.password.value
    }).subscribe({
      next: response => this.onAuthenticated(response),
      error: error => {
        this.isLoading = false;
        this.errorMessage = apiError(error, 'Could not sign in. Check your email and password and try again.').message;
      }
    });
  }

  public submitRegister() {
    if (this.registerForm.invalid || this.isLoading) {
      return;
    }
    this.errorMessage = null;
    this.isLoading = true;
    this._playlistService.SubmitRegistration({
      UserName: this.registerForm.controls.username.value,
      Email: this.registerForm.controls.email.value,
      Password: this.registerForm.controls.password.value
    }).subscribe({
      next: response => this.onAuthenticated(response),
      error: error => {
        this.isLoading = false;
        this.errorMessage = apiError(error, 'Could not create the account. Check your details and try again.').message;
      }
    });
  }

  private onAuthenticated(response: BrowserSession) {
    this.isLoading = false;
    this.authguard.onLogin(response);
    this.router.navigate(['/search']);
  }
}

/** make sure password fields are the same */
export const PasswordInputsMatch: ValidatorFn = (control: AbstractControl): ValidationErrors | null => {
  const password = control.get('password');
  const confirmPassword = control.get('confirmPassword');
  return password && confirmPassword && password.value !== confirmPassword.value ? { passwordMismatch: true } : null;
};

export interface LoginModel {
  username: string;
  password: string;
}
