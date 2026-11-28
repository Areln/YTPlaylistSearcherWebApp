import { ChangeDetectionStrategy, Component } from '@angular/core';
import { AbstractControl, FormBuilder, FormGroup, ValidationErrors, ValidatorFn } from '@angular/forms';
import { Router } from '@angular/router';
import { PlaylistService } from '../services/PlaylistService';
import { AuthGuard } from '../AuthGuard';

@Component({
  standalone: false,
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-login',
  templateUrl: './login.component.html',
  styleUrls: ['./login.component.css']
})
export class LoginComponent {

  isLoading = false;
  errorMessage: string | null = null;
  loginForm!: FormGroup;
  registerForm!: FormGroup;


  constructor(
    private formBuilder: FormBuilder,
    private router: Router,
    private _playlistService: PlaylistService,
    private authguard: AuthGuard) {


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
      error: () => {
        this.isLoading = false;
        this.errorMessage = 'Could not sign in. Check your email and password and try again.';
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
      error: () => {
        this.isLoading = false;
        this.errorMessage = 'Could not create the account. Check your details and try again.';
      }
    });
  }

  private onAuthenticated(response: AuthenticatedResponse) {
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
export interface AuthenticatedResponse {
  token: string;
  refreshToken: string;
}
