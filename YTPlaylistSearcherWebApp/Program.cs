using Azure.Monitor.OpenTelemetry.Exporter;
using OpenTelemetry.Logs;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Identity;
using YTPlaylistSearcherWebApp.Models;
using System.Threading.RateLimiting;
using Microsoft.EntityFrameworkCore;
using YTPlaylistSearcherWebApp.Data;
using YTPlaylistSearcherWebApp.Repositories;
using YTPlaylistSearcherWebApp.Services;

var builder = WebApplication.CreateBuilder(args);

var insightsConnection = builder.Configuration["APPLICATIONINSIGHTS_CONNECTION_STRING"];
var exportGoogleDiagnostics = builder.Configuration.GetValue<bool>("Telemetry:ExportGoogleDiagnostics");
if (exportGoogleDiagnostics && !string.IsNullOrWhiteSpace(insightsConnection))
{
    builder.Logging.AddFilter<OpenTelemetryLoggerProvider>((category, level) =>
        level >= LogLevel.Warning &&
        category is "YTPlaylistSearcherWebApp.Controllers.GoogleController" or "YTPlaylistSearcherWebApp.Controllers.YouTubeController" or "YTPlaylistSearcherWebApp.Services.ApiErrors");
    builder.Logging.AddOpenTelemetry(logging =>
    {
        logging.IncludeFormattedMessage = true;
        logging.AddAzureMonitorLogExporter(options =>
        {
            options.ConnectionString = insightsConnection;
            // This app exports diagnostic logs without a tracing provider.
            options.EnableTraceBasedLogsSampler = false;
        });
    });
}

builder.Services.AddAuthentication(BrowserSession.SchemeName)
    .AddScheme<AuthenticationSchemeOptions, BrowserSession>(BrowserSession.SchemeName, _ => { });

builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    foreach (var (name, limit) in new[] { ("queue-export-create", 2), ("queue-export-insert", 30) })
    {
        options.AddPolicy(name, context => RateLimitPartition.GetFixedWindowLimiter(
            context.User.FindFirst(System.Security.Claims.ClaimTypes.Upn)?.Value ??
            context.Connection.RemoteIpAddress?.MapToIPv6().ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions { PermitLimit = limit, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    }
    options.AddPolicy("playback", context => RateLimitPartition.GetFixedWindowLimiter(
        context.User.FindFirst(System.Security.Claims.ClaimTypes.Upn)?.Value ??
        context.Connection.RemoteIpAddress?.MapToIPv6().ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 20, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    options.AddPolicy("credentials", context => RateLimitPartition.GetSlidingWindowLimiter(
        context.Connection.RemoteIpAddress?.MapToIPv6().ToString() ?? "unknown",
        _ => new SlidingWindowRateLimiterOptions
        {
            PermitLimit = 10,
            Window = TimeSpan.FromMinutes(1),
            SegmentsPerWindow = 6,
            QueueLimit = 0
        }));
});

builder.Services.AddControllers().ConfigureApiBehaviorOptions(options =>
{
    options.SuppressMapClientErrors = true;
    options.InvalidModelStateResponseFactory = ApiErrors.Validation;
});

builder.Services.AddHttpClient();
builder.Services.AddHttpClient("PublicPlaylist")
    .RedactLoggedHeaders(_ => true)
    .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });
builder.Services.AddTransient<PublicPlaylistReader>();
builder.Services.AddDataProtection();
builder.Services.AddScoped<BrowserSessionIssuer>();
builder.Services.AddHttpClient<GoogleOAuth>()
    .RedactLoggedHeaders(_ => true)
    .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });
builder.Services.AddHttpClient("YouTubeManagement")
    .RedactLoggedHeaders(_ => true)
    .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });
builder.Services.AddTransient<IPlaylistService, PlaylistService>();
builder.Services.AddTransient<IPlaylistRepository, PlaylistRepository>();
builder.Services.AddTransient<ILoginService, LoginService>();
builder.Services.AddTransient<ILoginRepository, LoginRepository>();
builder.Services.AddScoped<IPasswordHasher<User>, PasswordHasher<User>>();

builder.Services.AddDbContext<YTPSContext>(options => options.UseMySQL(builder.Configuration.GetValue<string>("ConnectionStringYTPS")));

var app = builder.Build();

if (exportGoogleDiagnostics)
{
    if (string.IsNullOrWhiteSpace(insightsConnection))
        app.Logger.LogWarning("Google and YouTube diagnostics export is enabled but the Application Insights connection string is missing.");
    else
        app.Logger.LogInformation("Application Insights exporter configured for Google and YouTube warnings.");
}

// Configure the HTTP request pipeline.
if (!app.Environment.IsDevelopment())
{
    // The default HSTS value is 30 days. You may want to change this for production scenarios, see https://aka.ms/aspnetcore-hsts.
    app.UseHsts();
}

app.UseHttpsRedirection();
app.UseStaticFiles();
app.UseRouting();
var apiLogger = app.Services.GetRequiredService<ILoggerFactory>().CreateLogger(typeof(ApiErrors).FullName);
app.Use((context, next) => ApiErrors.Handle(context, next, apiLogger));
app.Use(async (context, next) =>
{
    if (!HttpMethods.IsGet(context.Request.Method) && !HttpMethods.IsHead(context.Request.Method) &&
        context.GetEndpoint() is not null)
    {
        var origin = context.Request.Headers.Origin.ToString();
        var expectedOrigin = $"{context.Request.Scheme}://{context.Request.Host}";
        var trustedOrigin = origin.Length == 0 || string.Equals(origin, expectedOrigin, StringComparison.OrdinalIgnoreCase) ||
            (app.Environment.IsDevelopment() && origin == "https://localhost:44422");
        if (!trustedOrigin || context.Request.Headers["X-YTPS-Request"] != "1")
        {
            context.Response.StatusCode = StatusCodes.Status403Forbidden;
            return;
        }
    }

    await next();
});
app.UseAuthentication();
app.UseRateLimiter();
app.Use(async (context, next) =>
{
    if (context.User.Identity?.IsAuthenticated == true)
        context.Response.Headers.CacheControl = "no-store";

    await next();
});
app.UseAuthorization();


app.MapControllerRoute(
    name: "default",
    pattern: "{controller}/{action=Index}/{id?}");

if (app.Environment.IsDevelopment())
{
    app.MapGet("/debug/routes", (IEnumerable<EndpointDataSource> endpointSources) =>
        string.Join("\n", endpointSources.SelectMany(source => source.Endpoints)));
}

foreach (var route in new[] { "/", "/search/{id?}", "/discover", "/shared", "/profile/{username}", "/loggedout", "/my-playlists/{playlistId?}", "/settings" })
{
    app.MapFallbackToFile(route, "index.html");
}

app.Run();
