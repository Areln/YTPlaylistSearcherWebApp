import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AppModule } from '../app.module';
import { PlaylistService } from '../services/PlaylistService';
import { of, Subject } from 'rxjs';
import { PlaylistSearchComponent } from './playlist-search.component';


describe('PlaylistSearchComponent', () => {
  let component: PlaylistSearchComponent;
  let fixture: ComponentFixture<PlaylistSearchComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppModule],
      providers: [
        { provide: PlaylistService, useValue: { GetPlaylists: () => of([]), sharedPostsChanged: new Subject<void>(), GetSharedPosts: () => of([]) } },
      ]
    })
    .compileComponents();

    fixture = TestBed.createComponent(PlaylistSearchComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
