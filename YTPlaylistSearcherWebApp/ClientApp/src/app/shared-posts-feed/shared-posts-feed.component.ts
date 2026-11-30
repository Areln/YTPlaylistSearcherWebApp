import { apiError } from '../services/api-error';
import { EMPTY, catchError, exhaustMap, finalize, startWith, switchMap, timer } from 'rxjs';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, Input } from '@angular/core';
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
  actionError = '';
  readonly deleting = new Set<number>();
  private readonly destroyRef = inject(DestroyRef);
  sharedPosts: FeedPost[] = [];

  constructor(private playlistService: PlaylistService) {
    playlistService.sharedPostsChanged.pipe(
      startWith(undefined),
      switchMap(() => timer(0, 15000).pipe(
        exhaustMap(() => playlistService.GetSharedPosts().pipe(
        catchError(error => {
          this.isLoading = false;
          this.errorMessage = apiError(error, 'Could not load shared playlists and videos.').message;
          return EMPTY;
        })
        ))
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
    if (this.deleting.has(post.postID)) return;
    this.deleting.add(post.postID);
    this.actionError = '';
    this.playlistService.DeletePost(post.postID).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.deleting.delete(post.postID))
    ).subscribe({
      next: () => {
        this.removePost(post.postID);
        this.playlistService.sharedPostsChanged.next();
      },
      error: error => this.actionError = apiError(error, 'Could not delete this post.').message
    });
  }
}
