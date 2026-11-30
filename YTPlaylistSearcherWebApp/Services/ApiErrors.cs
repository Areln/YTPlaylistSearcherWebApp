using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace YTPlaylistSearcherWebApp.Services;

public static class ApiErrors
{
    public static ProblemDetails Create(HttpContext context, int status, string code = null, string message = null)
    {
        var (defaultCode, defaultMessage) = status switch
        {
            400 => ("invalid_request", "The request could not be read."),
            401 => ("authentication_required", "Sign in again to continue."),
            403 => ("permission_denied", "You do not have permission to perform this action."),
            404 => ("not_found", "The requested resource was not found."),
            405 => ("method_not_allowed", "This operation does not support that request method."),
            409 => ("conflict", "The operation conflicts with existing data. Refresh and try again."),
            415 => ("unsupported_media_type", "The request format is not supported."),
            429 => ("rate_limited", "Too many requests. Try again later."),
            499 => ("request_cancelled", "The request was cancelled."),
            502 or 503 or 504 => ("upstream_unavailable", "A service is temporarily unavailable. Try again later."),
            _ when status >= 500 => ("internal_error", "Something went wrong. Try again later."),
            _ => ("invalid_request", "The request could not be completed.")
        };

        return new ProblemDetails
        {
            Status = status,
            Title = message ?? defaultMessage,
            Extensions = { ["code"] = code ?? defaultCode, ["reference"] = context.TraceIdentifier }
        };
    }

    public static ObjectResult Result(HttpContext context, int status, string code = null, string message = null)
    {
        context.Response.Headers.CacheControl = "no-store";
        var result = new ObjectResult(Create(context, status, code, message)) { StatusCode = status };
        result.ContentTypes.Add("application/problem+json");
        return result;
    }

    public static IActionResult Validation(ActionContext context)
    {
        context.HttpContext.Response.Headers.CacheControl = "no-store";
        var problem = Create(context.HttpContext, 400, "validation_failed", "Check the request fields and try again.");
        // Model binding errors can contain payload values and parser exception text.
        problem.Extensions["errors"] = context.ModelState
            .Where(entry => entry.Value.Errors.Count > 0)
            .ToDictionary(entry => entry.Key, _ => new[] { "A required value is missing or invalid." });
        var result = new ObjectResult(problem) { StatusCode = 400 };
        result.ContentTypes.Add("application/problem+json");
        return result;
    }

    public static async Task Handle(HttpContext context, Func<Task> next, ILogger logger)
    {
        try
        {
            await next();
        }
        catch (OperationCanceledException) when (context.RequestAborted.IsCancellationRequested)
        {
            if (!context.Response.HasStarted) context.Response.StatusCode = 499;
            return;
        }
        catch (Exception error)
        {
            var operation = context.GetEndpoint()?.DisplayName;
            var status = error switch
            {
                ApiOperationException expected => expected.Status,
                BadHttpRequestException bad => bad.StatusCode,
                _ when IsDataConflict(error) => 409,
                _ => 500
            };
            if (status >= 500)
                logger.LogError("API operation {Operation} failed with {ErrorType} ({Status}). Reference {Reference}. Stack {Stack}",
                    operation, error.GetType().Name, status, context.TraceIdentifier, error.StackTrace);
            else if (status == 409)
                logger.LogWarning("API operation {Operation} had a data conflict. Reference {Reference}.", operation, context.TraceIdentifier);

            if (context.Response.HasStarted)
            {
                context.Abort();
                return;
            }
            if (context.RequestAborted.IsCancellationRequested) return;
            context.Response.Clear();
            var expectedError = error as ApiOperationException;
            await Write(context, status, expectedError?.Code, expectedError?.Message);
            return;
        }

        if (!context.Response.HasStarted && context.Response.StatusCode >= 400 &&
            context.Response.ContentLength is null && context.Response.ContentType is null &&
            !context.RequestAborted.IsCancellationRequested)
            await Write(context, context.Response.StatusCode);
    }

    public static bool IsDataConflict(Exception error)
    {
        if (error is DbUpdateConcurrencyException) return true;
        // MySQL duplicate key, missing reference, deadlock or lock timeout.
        for (var cause = error; cause is not null; cause = cause.InnerException)
        {
            if (cause is MySql.Data.MySqlClient.MySqlException { Number: 1062 or 1451 or 1452 or 1213 or 1205 })
                return true;
        }
        return false;
    }

    private static Task Write(HttpContext context, int status, string code = null, string message = null)
    {
        context.Response.Headers.CacheControl = "no-store";
        context.Response.StatusCode = status;
        return context.Response.WriteAsJsonAsync(Create(context, status, code, message),
            options: null, contentType: "application/problem+json", cancellationToken: context.RequestAborted);
    }
}

public sealed class ApiOperationException(int status, string code, string message) : Exception(message)
{
    public int Status { get; } = status;
    public string Code { get; } = code;
}
