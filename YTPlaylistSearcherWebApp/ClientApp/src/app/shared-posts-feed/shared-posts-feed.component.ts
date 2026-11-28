import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { JwtHelperService } from '@auth0/angular-jwt';
import { SharedPostDTO } from '../DTOs/SharedPostDTO';
import { PlaylistService } from '../services/PlaylistService';
import { SignalrService } from '../services/signalr.service';

interface FeedPost extends SharedPostDTO {
  previewThumbnails: string[];
}

@Component({
  standalone: false,
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-shared-posts-feed',
  templateUrl: './shared-posts-feed.component.html',
  styleUrls: ['./shared-posts-feed.component.css']
})
export class SharedPostsFeedComponent {
  @Input() preview = false;
  readonly previewLimit = 5;
  isLoading = true;
  errorMessage = '';
  sharedPosts: FeedPost[] = [];

  constructor(
    private playlistService: PlaylistService,
    postHub: SignalrService,
    jwtHelper: JwtHelperService
  ) {
    playlistService.GetSharedPosts().pipe(takeUntilDestroyed()).subscribe({
      next: posts => {
        this.sharedPosts = posts.map(post => this.toFeedPost(post));
        this.isLoading = false;
      },
      error: () => {
        this.isLoading = false;
        this.errorMessage = 'Could not load shared playlists and videos.';
      }
    });

    postHub.newPost.pipe(takeUntilDestroyed()).subscribe(post => {
      const claims = jwtHelper.decodeToken();
      const userName = claims?.['http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name'] ?? claims?.unique_name;
      this.sharedPosts = [
        this.toFeedPost({ ...post, isOwned: post.userName === userName }),
        ...this.sharedPosts.filter(item => item.postID !== post.postID)
      ];
    });

    postHub.deletePost.pipe(takeUntilDestroyed()).subscribe(id => this.removePost(id));
  }

  private toFeedPost(post: SharedPostDTO): FeedPost {
    return {
      ...post,
      previewThumbnails: (post.thumbnail ?? '').split(',').map(url => url.trim()).filter(Boolean)
    };
  }

  private removePost(id: number) {
    this.sharedPosts = this.sharedPosts.filter(post => post.postID !== id);
  }

  DeletePost(post: SharedPostDTO) {
    this.playlistService.DeletePost(post.postID).subscribe({
      next: deleted => {
        if (deleted) {
          this.removePost(post.postID);
        } else {
          this.errorMessage = 'Could not delete this post.';
        }
      },
      error: () => this.errorMessage = 'Could not delete this post.'
    });
  }
}
