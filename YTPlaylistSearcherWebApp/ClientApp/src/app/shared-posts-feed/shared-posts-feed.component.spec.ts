import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AppModule } from '../app.module';
import { PlaylistService } from '../services/PlaylistService';
import { of, Subject } from 'rxjs';
import { SignalrService } from '../services/signalr.service';

import { SharedPostsFeedComponent } from './shared-posts-feed.component';

describe('SharedPostsFeedComponent', () => {
  let component: SharedPostsFeedComponent;
  let fixture: ComponentFixture<SharedPostsFeedComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppModule],
      providers: [
        { provide: PlaylistService, useValue: { GetSharedPosts: () => of([]) } },
        { provide: SignalrService, useValue: { newPost: new Subject(), deletePost: new Subject() } }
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
