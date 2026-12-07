export type Privacy = 'private' | 'unlisted' | 'public';

export interface ManagedThumbnail {
  url: string;
  width: number | null;
  height: number | null;
}

export interface ManagedPlaylist {
  playlistId: string;
  title: string | null;
  description: string | null;
  visibility: Privacy | null;
  thumbnails: Readonly<Partial<Record<string, ManagedThumbnail>>>;
  ownerChannelId: string | null;
  ownerChannelTitle: string | null;
  videoCount: number | null;
  publishedAt: string | null;
  defaultLanguage: string | null;
  podcastStatus: string | null;
}

export interface ManagedPlaylistItem {
  playlistItemId: string;
  videoId: string | null;
  playlistId: string | null;
  position: number | null;
  title: string | null;
  description: string | null;
  thumbnails: ManagedPlaylist['thumbnails'];
  videoOwnerChannelId: string | null;
  videoOwnerChannelTitle: string | null;
  addedByChannelId: string | null;
  addedAt: string | null;
  videoPublishedAt: string | null;
  duration: string | null;
  availability: 'unknown' | 'unavailable';
  hasRemovalIdentity: boolean;
}

export interface ManagedPage<T> {
  items: T[];
  nextPageToken: string | null;
  totalCount: number | null;
  hasMore: boolean;
  isComplete: boolean;
}

// Tracks a chain starting at its first page. A terminal continuation page alone
// cannot establish that the browser has read the entire collection.
export const managedContinuationLimit = 120;

export class ManagedCollection<T> {
  items: T[] = [];
  nextPageToken: string | null = null;
  totalCount: number | null = null;
  isComplete = false;
  paginationIssue = false;
  private readonly consumedTokens = new Set<string>();

  constructor(private readonly identity: (item: T) => string) {}

  get consumedPageCount() { return this.consumedTokens.size; }

  fork(): ManagedCollection<T> {
    const copy = new ManagedCollection(this.identity);
    copy.items = [...this.items];
    copy.nextPageToken = this.nextPageToken;
    copy.totalCount = this.totalCount;
    copy.isComplete = this.isComplete;
    copy.paginationIssue = this.paginationIssue;
    for (const token of this.consumedTokens) copy.consumedTokens.add(token);
    return copy;
  }

  reset(): void {
    this.items = [];
    this.nextPageToken = null;
    this.totalCount = null;
    this.isComplete = false;
    this.paginationIssue = false;
    this.consumedTokens.clear();
  }

  apply(page: ManagedPage<T>, token: string): void {
    if (!token) this.reset();
    else if (token !== this.nextPageToken || this.consumedTokens.has(token)) return;
    else this.consumedTokens.add(token);

    const byId = new Map(this.items.map(item => [this.identity(item), item]));
    for (const item of page.items) byId.set(this.identity(item), item);
    this.items = [...byId.values()];
    this.totalCount = page.totalCount ?? this.totalCount;
    const next = page.nextPageToken;
    const repeated = !!next && this.consumedTokens.has(next);
    const shortfall = !next && this.totalCount !== null && this.totalCount > this.items.length;
    this.paginationIssue = repeated || shortfall;
    this.nextPageToken = repeated ? null : next;
    this.isComplete = !page.hasMore && !next && !this.paginationIssue && (!!token || page.isComplete);
  }

  upsert(item: T): void {
    const key = this.identity(item);
    const index = this.items.findIndex(row => this.identity(row) === key);
    if (index < 0) {
      this.items = [item, ...this.items];
      this.totalCount = null;
    } else {
      this.items = this.items.map(row => this.identity(row) === key ? item : row);
    }
  }

  remove(key: string): void {
    this.items = this.items.filter(row => this.identity(row) !== key);
    this.totalCount = null;
  }
}
