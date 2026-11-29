
export interface PlaylistDTO {
  id: number,
  playlistID: string;
  playlistTitle: string;
  channelOwner: string;
  previewThumbnails?: string[];
  refreshWarning?: string;
  videos: VideoDTO[];
}

export interface VideoDTO {
  id: number,
  videoID: string;
  title: string;
  channelTitle: string;
  description: string;
  thumbnail: string;
  addedToPlaylistDate: string | null;
  VideoPublishedDate: string | null;
  playlists: PlaylistDTO[];
}
