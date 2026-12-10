using System.Text.Json;
using System.Text.Json.Serialization;
using DispatchDash.Api.Endpoints;
using DispatchDash.Api.Hubs;
using DispatchDash.Api.Services;

var builder = WebApplication.CreateBuilder(args);

// Serialize enums as camelCase strings (e.g. TimeWindow.Morning → "morning")
var enumConverter = new JsonStringEnumConverter(JsonNamingPolicy.CamelCase);

builder.Services.AddSignalR()
    .AddJsonProtocol(options =>
    {
        options.PayloadSerializerOptions.Converters.Add(enumConverter);
    });

builder.Services.ConfigureHttpJsonOptions(options =>
{
    options.SerializerOptions.Converters.Add(enumConverter);
});
builder.Services.AddSingleton<ScoringService>();
builder.Services.AddSingleton<FeasibilityChecker>();
builder.Services.AddSingleton<GameManager>();
builder.Services.AddSingleton<GameTimerService>();
builder.Services.AddSingleton<RouteOptimizer>();

// SolverTech map tiles, proxied same-origin (see TileProxyEndpoints). 200 MB in-memory cache.
builder.Services.AddMemoryCache(o => o.SizeLimit = 200L * 1024 * 1024);
builder.Services.AddHttpClient(TileProxyEndpoints.HttpClientName, c => c.Timeout = TimeSpan.FromSeconds(20));

// The client is also served from Azure Static Web Apps on dispatch-dash.solvertech.cz (the Free App
// Service plan cannot take a custom domain), so the API, the hub and the tile proxy accept that origin.
// More origins (the Static Web App's own *.azurestaticapps.net address) come from Cors__Origins.
var corsOrigins = new[] { "https://dispatch-dash.solvertech.cz" }
    .Concat((builder.Configuration["Cors:Origins"] ?? "")
        .Split([',', ';', ' '], StringSplitOptions.RemoveEmptyEntries))
    .ToArray();
builder.Services.AddCors(o => o.AddDefaultPolicy(p => p
    .WithOrigins(corsOrigins)
    .AllowAnyHeader()
    .AllowAnyMethod()
    .AllowCredentials()));

var app = builder.Build();

// Precompute the best solution of every round so round ends never wait for the solver.
app.Services.GetRequiredService<RouteOptimizer>().WarmUp();

app.UseDefaultFiles();
app.UseStaticFiles();
app.UseCors();

app.MapGameEndpoints();
app.MapRoundEndpoints();
app.MapTileProxyEndpoints();
// Server-Sent Events / long polling only: the Free App Service tier allows 5 WebSockets at a time.
app.MapHub<GameHub>("/hub/game", o => o.Transports =
    Microsoft.AspNetCore.Http.Connections.HttpTransportType.ServerSentEvents |
    Microsoft.AspNetCore.Http.Connections.HttpTransportType.LongPolling);

app.MapFallbackToFile("index.html");

app.Run();
