import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AppModule } from '../app.module';
import { PlaylistService } from '../services/PlaylistService';
import { of } from 'rxjs';

import { PlaylistsViewComponent } from './playlists-view.component';

describe('PlaylistsViewComponent', () => {
  let component: PlaylistsViewComponent;
  let fixture: ComponentFixture<PlaylistsViewComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppModule],
      providers: [
        { provide: PlaylistService, useValue: { GetPlaylists: () => of([]) } },
        { provide: 'BASE_URL', useValue: '/' }
      ]
    })
    .compileComponents();

    fixture = TestBed.createComponent(PlaylistsViewComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
