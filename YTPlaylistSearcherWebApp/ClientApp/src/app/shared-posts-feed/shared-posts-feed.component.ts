import { EMPTY, catchError, exhaustMap, merge, timer } from 'rxjs';
import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SharedPostDTO } from '../DTOs/SharedPostDTO';
import { PlaylistService } from '../services/PlaylistService';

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

  constructor(private playlistService: PlaylistService) {
    merge(timer(0, 15000), playlistService.sharedPostsChanged).pipe(
      exhaustMap(() => playlistService.GetSharedPosts().pipe(
        catchError(() => {
          this.isLoading = false;
          this.errorMessage = 'Could not load shared playlists and videos.';
          return EMPTY;
        })
      )),
      takeUntilDestroyed()
    ).subscribe(posts => {
      this.sharedPosts = posts.map(post => this.toFeedPost(post));
      this.isLoading = false;
      this.errorMessage = '';
    });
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
