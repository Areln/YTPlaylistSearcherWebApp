using System.Net;

namespace YTPlaylistSearcherWebApp.Models;

public enum PlaylistRetrievalOutcome
{
    Complete, Empty, Incomplete, Inaccessible, InvalidIdentifier, QuotaExceeded,
    RateLimited, TemporaryFailure, InvalidResponse, Cancelled, UpstreamRejected
}

public sealed record PublicPlaylistResult(
    PlaylistRetrievalOutcome Outcome, IReadOnlyList<YTVideo> Items, PlaylistDetails Details,
    int PagesRequested, bool PaginationCompleted = false, bool LimitReached = false,
    PlaylistRetrievalOutcome? FailureCause = null, HttpStatusCode? Status = null, string Reason = null)
{
    public bool IsComplete => Outcome is PlaylistRetrievalOutcome.Complete or PlaylistRetrievalOutcome.Empty;
}
