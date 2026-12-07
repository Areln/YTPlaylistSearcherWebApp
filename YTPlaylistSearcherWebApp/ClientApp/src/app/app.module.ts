import { PlaybackPanelComponent } from './playback/playback-panel.component';
import { QueueExportProgressComponent } from './playback/queue-export-progress.component';
import { InlineVideoPlayerComponent } from './playback/inline-video-player.component';
import { PersonalLibraryComponent } from './my-playlists/personal-library.component';
import { MatDividerModule } from '@angular/material/divider';
import { MatMenuModule } from '@angular/material/menu';
import { AccountSettingsComponent } from './account-settings/account-settings.component';
import { BrowserModule } from '@angular/platform-browser';
import { NgModule } from '@angular/core';
import { HTTP_INTERCEPTORS, HttpClientModule } from '@angular/common/http';
import { RouterModule } from '@angular/router';

import { AppComponent } from './app.component';
import { AppShellComponent } from './app-shell/app-shell.component';
import { DialogModule } from '@angular/cdk/dialog';
import { MatTooltipModule } from '@angular/material/tooltip';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { SharedModule } from './shared/shared.module';
import { ScrollToTopComponent } from './scroll-to-top/scroll-to-top.component';
import { PlaylistSearchComponent } from './playlist-search/playlist-search.component';
import { PlaylistsViewComponent } from './playlists-view/playlists-view.component';
import { LoginComponent } from './login/login.component';
import { VideoToolbarComponent } from './my-playlists/video-toolbar.component';
import { ManagedVideoListComponent } from './my-playlists/managed-video-list.component';
import { PlaylistNavigationComponent } from './my-playlists/playlist-navigation.component';
import { MyPlaylistsComponent } from './my-playlists/my-playlists.component';
import { HomeComponent } from './home/home.component';
import { AuthGuard } from './AuthGuard';
import { SharedPostsFeedComponent } from './shared-posts-feed/shared-posts-feed.component';
import { MyProfileComponent } from './my-profile/my-profile.component';
import { MyPostsComponent } from './my-profile/my-posts/my-posts.component';
import { DiscoverSearchComponent } from './discover-search/discover-search.component';
import { DiscoverSearchDetailsComponent } from './discover-search/discover-search-details/discover-search-details.component';
import { SafePipe } from './safe.pipe';
import { CommentSectionComponent } from './shared/comment-section/comment-section.component';
import { SessionRequestInterceptor } from '../SessionRequestInterceptor';
import { ProfileComponent } from './profile/profile.component';

@NgModule({
  declarations: [
    AppComponent,
    AppShellComponent,
    AccountSettingsComponent,
    HomeComponent,
    PlaylistSearchComponent,
    ScrollToTopComponent,
    PlaylistsViewComponent,
    LoginComponent,
    MyPlaylistsComponent,
    SharedPostsFeedComponent,
    MyProfileComponent,
    MyPostsComponent,
    DiscoverSearchComponent,
    DiscoverSearchDetailsComponent,
    SafePipe,
    CommentSectionComponent,
    ProfileComponent
  ],
  imports: [
    PlaybackPanelComponent,
    QueueExportProgressComponent,
    InlineVideoPlayerComponent,
    PlaylistNavigationComponent,
    ManagedVideoListComponent,
    VideoToolbarComponent,
    BrowserModule,
    HttpClientModule,
    RouterModule.forRoot([
      { path: 'loggedout', component: LoginComponent },
      { path: 'my-playlists/all-videos', component: PersonalLibraryComponent, pathMatch: 'full', canActivate: [AuthGuard] },
      { path: 'settings', component: AccountSettingsComponent, canActivate: [AuthGuard] },
      {
        matcher: segments => segments[0]?.path === 'my-playlists' && segments.length <= 2
          ? { consumed: segments, posParams: segments[1] ? { playlistId: segments[1] } : undefined }
          : null,
        component: MyPlaylistsComponent,
        canActivate: [AuthGuard],
        canDeactivate: [(workspace: MyPlaylistsComponent, _, __, next) =>
          workspace.canLeave(/^\/my-playlists(?:\/|\?|$)/.test(next.url))]
      },
      { path: 'search/:id', component: PlaylistSearchComponent, pathMatch: 'full', canActivate: [AuthGuard] },
      { path: 'profile/:username', component: ProfileComponent, pathMatch: 'full', canActivate: [AuthGuard] },
      { path: 'search', component: PlaylistSearchComponent, pathMatch: 'full', canActivate: [AuthGuard] },
      { path: '', component: PlaylistSearchComponent, pathMatch: 'full', canActivate: [AuthGuard] },
      { path: 'shared', component: SharedPostsFeedComponent, canActivate: [AuthGuard] },
      { path: 'discover', component: DiscoverSearchComponent, canActivate: [AuthGuard] }

    ]),
    BrowserAnimationsModule,
    DialogModule,
    MatTooltipModule,
    MatMenuModule,
    MatDividerModule,
    SharedModule,
  ],
  providers: [
    AuthGuard,
    {
      provide: HTTP_INTERCEPTORS,
      useClass: SessionRequestInterceptor,
      multi: true
    }
  ],
  bootstrap: [AppComponent]
})
export class AppModule { }
