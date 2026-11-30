import { Type } from '@angular/core';

import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { EMPTY } from 'rxjs';
import { DeleteDialogData, MetadataDialogData, PlaylistDeleteDialog, PlaylistMetadataDialog } from './playlist-dialogs';
import { ManagedPlaylist } from '../services/managed-playlist';

const playlist: ManagedPlaylist = {
  playlistId: 'PL-test', title: 'Studio sessions', description: 'Listening notes', visibility: 'unlisted',
  videoCount: 7, thumbnails: {}, ownerChannelId: null, ownerChannelTitle: null, publishedAt: null,
  defaultLanguage: null, podcastStatus: null
};

function setup<T>(type: Type<T>, data: MetadataDialogData | DeleteDialogData) {
  const close = jasmine.createSpy('close');
  TestBed.configureTestingModule({
    imports: [type],
    providers: [
      { provide: MAT_DIALOG_DATA, useValue: data },
      { provide: MatDialogRef, useValue: { close, keydownEvents: () => EMPTY, backdropClick: () => EMPTY } }
    ]
  });
  return { component: TestBed.createComponent(type).componentInstance, close };
}

describe('Playlist dialogs', () => {
  const actions = { error: () => '', needsRefresh: () => false, verify: async () => false };

  it('defaults creation to private and requires a nonblank title', () => {
    const save = jasmine.createSpy('save');
    const { component } = setup(PlaylistMetadataDialog, { ...actions, save });
    expect(component.visibility).toBe('private');
    component.title = '   ';
    component.submit();
    expect(component.attempted).toBeTrue();
    expect(save).not.toHaveBeenCalled();
  });

  it('initializes metadata and skips unchanged edits', () => {
    const save = jasmine.createSpy('save');
    const { component } = setup(PlaylistMetadataDialog, { ...actions, playlist, save });
    expect([component.title, component.description, component.visibility]).toEqual(['Studio sessions', 'Listening notes', 'unlisted']);
    component.submit();
    expect(save).not.toHaveBeenCalled();
  });

  it('retains draft data on failure and blocks concurrent submission and dismissal', async () => {
    let done!: (saved: boolean) => void;
    const save = jasmine.createSpy('save').and.returnValue(new Promise(resolve => done = resolve));
    const { component, close } = setup(PlaylistMetadataDialog, { ...actions, save });
    component.title = 'New playlist';
    component.description = 'Draft notes';
    const request = component.submit();
    component.submit();
    component.operation.cancel();
    expect(save).toHaveBeenCalledOnceWith({ title: 'New playlist', description: 'Draft notes', privacyStatus: 'private' });
    expect(close).not.toHaveBeenCalled();
    done(false);
    await request;
    expect(component.description).toBe('Draft notes');
    spyOn(window, 'confirm').and.returnValue(false);
    component.operation.cancel();
    expect(close).not.toHaveBeenCalled();
  });

  it('cancels deletion with no request and submits only after acknowledgment', async () => {
    const remove = jasmine.createSpy('remove').and.resolveTo(true);
    const { component, close } = setup(PlaylistDeleteDialog, { ...actions, playlist, remove });
    component.submit();
    expect(remove).not.toHaveBeenCalled();
    component.operation.cancel();
    expect(close).toHaveBeenCalledOnceWith();
    component.acknowledged = true;
    await component.submit();
    expect(remove).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledWith(true);
  });
});
