import { apiError } from '../../services/api-error';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, Input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup } from '@angular/forms';
import { IVideoCommentDTO } from '../../DTOs/IVideoCommentDTO';
import { PlaylistService } from '../../services/PlaylistService';

@Component({
  standalone: false,
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'app-comment-section',
  templateUrl: './comment-section.component.html',
  styleUrls: ['./comment-section.component.css']
})
export class CommentSectionComponent {
  @Input() videoID!: number;

  private readonly destroyRef = inject(DestroyRef);
  readonly commentForm = new FormGroup({
    commentInput: new FormControl('', { nonNullable: true })
  });

  comments: IVideoCommentDTO[] = [];
  loaded = false;
  loading = false;
  updating = false;
  loadError = '';
  actionError = '';

  constructor(private service: PlaylistService) {}

  openComments() {
    if (!this.loaded) this.loadComments();
  }

  loadComments() {
    if (this.loading) return;
    this.loading = true;
    this.loadError = '';
    this.service.GetVideoComments(this.videoID).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: comments => {
        this.comments = comments;
        this.loaded = true;
        this.loading = false;
      },
      error: error => {
        this.loadError = apiError(error, 'Could not load comments.').message;
        this.loading = false;
      }
    });
  }

  createComment() {
    const comment = this.commentForm.controls.commentInput.value.trim();
    if (!comment || this.updating || this.loading) return;

    this.updating = true;
    this.actionError = '';
    this.service.CreateComment(this.videoID, comment).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.commentForm.reset();
        this.updating = false;
        this.loadComments();
      },
      error: error => {
        const failure = apiError(error, 'Could not post your comment.');
        this.actionError = failure.code === 'network_error' ? 'Your comment may have been posted. Reload comments before trying again.' : failure.message;
        this.updating = false;
      }
    });
  }

  deleteComment(commentID: number) {
    if (this.updating || this.loading) return;

    this.updating = true;
    this.actionError = '';
    this.service.DeleteComment(commentID).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.comments = this.comments.filter(comment => comment.id !== commentID);
        this.updating = false;
        this.loadComments();
      },
      error: error => {
        this.actionError = apiError(error, 'Could not delete the comment.').message;
        this.updating = false;
      }
    });
  }
}
