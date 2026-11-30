using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using System.Globalization;
using YTPlaylistSearcherWebApp.Data;
using YTPlaylistSearcherWebApp.DTOs;
using YTPlaylistSearcherWebApp.Services;

namespace YTPlaylistSearcherWebApp.Controllers;

[ApiController]
[Route("[controller]")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public class LoginController(YTPSContext context, ILoginService loginService, BrowserSessionIssuer sessions) : ControllerBase
{
    [HttpPost("Submit")]
    [EnableRateLimiting("credentials")]
    public async Task<IActionResult> Submit(LoginModel request)
    {
        if (string.IsNullOrWhiteSpace(request.UserName) || string.IsNullOrEmpty(request.Password) || request.Password.Length > 1024)
            return ApiErrors.Result(HttpContext, 401, "invalid_credentials", "The username, email or password is incorrect.");

        return await StartSession(await loginService.AttemptLogin(context, request));
    }

    [HttpPost("Register")]
    [EnableRateLimiting("credentials")]
    public async Task<IActionResult> Register(LoginModel request, CancellationToken ct)
    {
        request.UserName = request.UserName?.Trim();
        request.Email = request.Email?.Trim();
        if (string.IsNullOrWhiteSpace(request.UserName) || request.UserName.Length > 45 ||
            string.IsNullOrWhiteSpace(request.Email) || request.Email.Length > 45 ||
            !new System.ComponentModel.DataAnnotations.EmailAddressAttribute().IsValid(request.Email) ||
            string.IsNullOrWhiteSpace(request.Password) || request.Password.Length > 1024)
            return ApiErrors.Result(HttpContext, 400, "validation_failed", "Enter a username and valid email of up to 45 characters and a password.");

        await using var transaction = await context.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable, ct);
        var user = await loginService.SubmitRegistration(context, request);
        if (user is null)
            return ApiErrors.Result(HttpContext, 409, "account_conflict", "An account already uses those details.");

        var session = await sessions.Create(user.UserID);
        await transaction.CommitAsync(ct);
        sessions.Append(Response, session);
        return Ok(new { userName = user.UserName });
    }
    [HttpGet("session")]
    [Authorize]
    public IActionResult Session() => Ok(new { userName = User.Identity.Name });

    [HttpPost("logout")]
    public async Task<IActionResult> Logout(CancellationToken cancellationToken)
    {
        var session = await HttpContext.AuthenticateAsync();
        if (session.Succeeded)
        {
            var authId = int.Parse(session.Properties.Items["authId"], CultureInfo.InvariantCulture);
            var hash = session.Properties.Items["sessionHash"];
            await context.Userauthentications.Where(record => record.Id == authId && record.RefreshToken == hash)
                .ExecuteUpdateAsync(setters => setters
                    .SetProperty(record => record.RefreshToken, (string)null)
                    .SetProperty(record => record.RefreshDate, (DateTime?)null), cancellationToken);
        }

        Response.Cookies.Delete(BrowserSession.CookieName, BrowserSession.CookieSettings());
        return NoContent();
    }

    private async Task<IActionResult> StartSession(UserDTO user)
    {
        if (user is null) return ApiErrors.Result(HttpContext, 401, "invalid_credentials", "The username, email or password is incorrect.");

        await sessions.SignIn(Response, user.UserID);
        return Ok(new { userName = user.UserName });
    }
}
