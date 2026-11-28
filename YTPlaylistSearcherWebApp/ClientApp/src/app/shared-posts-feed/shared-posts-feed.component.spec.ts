import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AppModule } from '../app.module';
import { PlaylistService } from '../services/PlaylistService';
import { of, Subject } from 'rxjs';

import { SharedPostsFeedComponent } from './shared-posts-feed.component';

describe('SharedPostsFeedComponent', () => {
  let component: SharedPostsFeedComponent;
  let fixture: ComponentFixture<SharedPostsFeedComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppModule],
      providers: [
        { provide: PlaylistService, useValue: { sharedPostsChanged: new Subject<void>(), GetSharedPosts: () => of([]) } },
      ]
    })
    .compileComponents();

    fixture = TestBed.createComponent(SharedPostsFeedComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
