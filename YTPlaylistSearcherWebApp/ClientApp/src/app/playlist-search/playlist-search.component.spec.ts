import { PlaylistDTO } from '../DTOs/PlaylistDTO';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AppModule } from '../app.module';
import { PlaylistService } from '../services/PlaylistService';
import { of, Subject } from 'rxjs';
import { PlaylistSearchComponent } from './playlist-search.component';


describe('PlaylistSearchComponent', () => {
  let component: PlaylistSearchComponent;
  let fixture: ComponentFixture<PlaylistSearchComponent>;
  let requests: Map<string, Subject<PlaylistDTO>>;

  beforeEach(async () => {
    requests = new Map();
    await TestBed.configureTestingModule({
      imports: [AppModule],
      providers: [
        { provide: PlaylistService, useValue: { GetPlaylists: () => of([]), GetPlaylist: (id: string) => {
          const request = new Subject<PlaylistDTO>();
          requests.set(id, request);
          return request;
        }, sharedPostsChanged: new Subject<void>(), GetSharedPosts: () => of([]) } },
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

  it('cancels an older playlist request after the user selects a different playlist', () => {
    component.PlaylistSelected('old');
    component.PlaylistSelected('new');
    requests.get('old')!.next({ id: 1, playlistID: 'old', playlistTitle: 'Old', channelOwner: '', videos: [] });
    expect(component.isLoading).toBeTrue();
    expect(component.playlist?.playlistID).toBeUndefined();
    const current = requests.get('new')!;
    current.next({ id: 2, playlistID: 'new', playlistTitle: 'New', channelOwner: '', videos: [] });
    current.complete();
    expect(component.playlist?.playlistID).toBe('new');
    expect(component.isLoading).toBeFalse();
  });
});
