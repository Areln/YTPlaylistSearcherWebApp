import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { EMPTY } from 'rxjs';
import { ManagedVideoDialogComponent } from './managed-video-dialog.component';
import { loadedVideoCount, parseVideoInput, watchUrl } from './managed-video';

describe('Managed video presentation and actions', () => {
  it('only constructs links from valid video IDs and accepts supported YouTube input', () => {
    expect(watchUrl('abcdefghijk')).toBe('https://www.youtube.com/watch?v=abcdefghijk');
    expect(watchUrl('../watch?v=')).toBeNull();
    expect(parseVideoInput(' https://youtu.be/abcdefghijk?t=5 ')).toBe('abcdefghijk');
    expect(parseVideoInput('https://www.youtube.com/shorts/abcdefghijk')).toBe('abcdefghijk');
    expect(parseVideoInput('https://youtube.com.example.test/watch?v=abcdefghijk')).toBeNull();
  });

  it('distinguishes complete, known partial and unknown partial counts', () => {
    expect(loadedVideoCount(73, 73, true, false)).toBe('73 videos');
    expect(loadedVideoCount(50, 73, false, true)).toBe('50 of 73 videos loaded');
    expect(loadedVideoCount(50, null, false, true)).toBe('50 videos loaded · more available');
  });

  it('preserves failed insertion input and blocks cancellation and duplicates while pending', async () => {
    let finish!: (ok: boolean) => void;
    const save = jasmine.createSpy('save').and.returnValue(new Promise(resolve => finish = resolve));
    const close = jasmine.createSpy('close');
    TestBed.configureTestingModule({
      imports: [ManagedVideoDialogComponent],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: {
          mode: 'add', playlistTitle: 'Destination', save, error: () => '', needsRefresh: () => false, verify: async () => {}
        } },
        { provide: MatDialogRef, useValue: { close, keydownEvents: () => EMPTY, backdropClick: () => EMPTY } }
      ]
    });
    const dialog = TestBed.createComponent(ManagedVideoDialogComponent).componentInstance;
    dialog.submit();
    expect(save).not.toHaveBeenCalled();
    dialog.operation.cancel();
    expect(close).toHaveBeenCalledTimes(1);
    dialog.input = 'https://youtu.be/abcdefghijk';
    const pending = dialog.submit();
    dialog.submit();
    dialog.operation.cancel();
    expect(save).toHaveBeenCalledOnceWith('abcdefghijk');
    expect(close).toHaveBeenCalledTimes(1);
    finish(false);
    await pending;
    expect(dialog.input).toBe('https://youtu.be/abcdefghijk');
  });
});
