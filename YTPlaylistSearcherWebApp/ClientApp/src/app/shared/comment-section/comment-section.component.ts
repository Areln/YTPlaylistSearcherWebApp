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
  loadError = false;
  actionError = '';

  constructor(private service: PlaylistService) {}

  openComments() {
    if (!this.loaded) this.loadComments();
  }

  loadComments() {
    if (this.loading) return;
    this.loading = true;
    this.loadError = false;
    this.service.GetVideoComments(this.videoID).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: comments => {
        this.comments = comments;
        this.loaded = true;
        this.loading = false;
      },
      error: () => {
        this.loadError = true;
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
      error: () => {
        this.actionError = 'Could not post your comment. Try again.';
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
      error: () => {
        this.actionError = 'Could not delete the comment. Try again.';
        this.updating = false;
      }
    });
  }
}
