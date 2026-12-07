import { PlaybackActionsComponent, PlaybackResultsComponent } from '../playback/playback-actions.component';
import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';


import { ThumbnailPreviewComponent } from './thumbnail-preview.component';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatDividerModule } from '@angular/material/divider';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatPaginatorModule } from '@angular/material/paginator';
import { MatDialogModule } from '@angular/material/dialog';

@NgModule({
  imports: [ThumbnailPreviewComponent, PlaybackActionsComponent, PlaybackResultsComponent],
  exports: [
    PlaybackActionsComponent, PlaybackResultsComponent,
    CommonModule,
    FormsModule,
    MatProgressBarModule,
    MatFormFieldModule,
    MatInputModule,
    MatDividerModule,
    MatButtonModule,
    ReactiveFormsModule,
    MatCardModule,
    ThumbnailPreviewComponent,
    MatExpansionModule,
    MatPaginatorModule,
    MatDialogModule
  ]
})
export class SharedModule { }
