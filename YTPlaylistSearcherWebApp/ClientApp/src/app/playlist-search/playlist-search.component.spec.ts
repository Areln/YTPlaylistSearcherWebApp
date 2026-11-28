import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AppModule } from '../app.module';
import { PlaylistService } from '../services/PlaylistService';
import { of, Subject } from 'rxjs';
import { SignalrService } from '../services/signalr.service';
import { PlaylistSearchComponent } from './playlist-search.component';


describe('PlaylistSearchComponent', () => {
  let component: PlaylistSearchComponent;
  let fixture: ComponentFixture<PlaylistSearchComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppModule],
      providers: [
        { provide: PlaylistService, useValue: { GetPlaylists: () => of([]), GetSharedPosts: () => of([]) } },
        { provide: SignalrService, useValue: { newPost: new Subject(), deletePost: new Subject() } }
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
