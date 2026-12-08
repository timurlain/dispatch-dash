namespace DispatchDash.Api.Endpoints;

using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Caching.Memory;

/// <summary>
/// Same-origin proxy for the SolverTech map tile server (SolverTech.MapLibre.Server). Its
/// <c>/tiles/*</c> endpoints send no CORS headers, so the browser has to load them from this origin.
/// Mirrors the solvertech-map-page skill's serve.ps1: byte ranges are forwarded (the PMTiles archive
/// is read with Range requests), absolute tile URLs inside styles are rewritten to this origin,
/// and answers are cached in memory so a classroom of phones mostly hits the cache.
/// </summary>
public static partial class TileProxyEndpoints
{
    public const string HttpClientName = "tiles";
    private const string DefaultUpstream = "https://arete-stg.solvertech.cz";

    // Only what a style needs; live traffic (valhalla) and anything else stays unreachable.
    private static readonly string[] AllowedPrefixes = ["styles/", "map.pmtiles", "fonts/", "sprites/"];
    private static readonly string[] ForwardedHeaders = ["Content-Type", "Content-Range", "Accept-Ranges", "ETag", "Last-Modified"];

    [GeneratedRegex("https?://[^/\"]+/tiles/")]
    private static partial Regex TileUrl();

    private sealed record CachedAnswer(int Status, Dictionary<string, string> Headers, byte[] Body);

    public static void MapTileProxyEndpoints(this WebApplication app)
    {
        var upstream = (app.Configuration["Tiles:Upstream"] ?? DefaultUpstream).TrimEnd('/');

        app.MapGet("/tiles/{**path}", async (string path, HttpContext ctx, IHttpClientFactory clients, IMemoryCache cache) =>
        {
            if (!AllowedPrefixes.Any(p => path.StartsWith(p, StringComparison.Ordinal)) || path.Contains(".."))
                return Results.NotFound();

            var range = ctx.Request.Headers.Range.ToString();
            var key = $"tiles:{path}{ctx.Request.QueryString}|{range}";

            if (!cache.TryGetValue(key, out CachedAnswer? answer) || answer is null)
            {
                using var msg = new HttpRequestMessage(HttpMethod.Get, $"{upstream}/tiles/{path}{ctx.Request.QueryString}");
                if (range.Length > 0) msg.Headers.TryAddWithoutValidation("Range", range);

                HttpResponseMessage res;
                try
                {
                    res = await clients.CreateClient(HttpClientName).SendAsync(msg, ctx.RequestAborted);
                }
                catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
                {
                    return Results.StatusCode(StatusCodes.Status502BadGateway);
                }

                using (res)
                {
                    var headers = new Dictionary<string, string>();
                    foreach (var name in ForwardedHeaders)
                    {
                        if (res.Headers.TryGetValues(name, out var v) || res.Content.Headers.TryGetValues(name, out v))
                            headers[name] = string.Join(", ", v);
                    }
                    var body = await res.Content.ReadAsByteArrayAsync(ctx.RequestAborted);
                    answer = new CachedAnswer((int)res.StatusCode, headers, body);
                }

                if (answer.Status is 200 or 206)
                {
                    cache.Set(key, answer, new MemoryCacheEntryOptions
                    {
                        Size = answer.Body.Length,
                        SlidingExpiration = TimeSpan.FromHours(6),
                    });
                }
            }

            var outBody = answer.Body;
            if (path.StartsWith("styles/", StringComparison.Ordinal) && answer.Status == 200)
            {
                // Styles carry absolute URLs of the upstream; point them at this origin instead.
                var scheme = ctx.Request.Headers["X-Forwarded-Proto"].FirstOrDefault() ?? ctx.Request.Scheme;
                var origin = $"{scheme}://{ctx.Request.Host}/tiles/";
                outBody = Encoding.UTF8.GetBytes(TileUrl().Replace(Encoding.UTF8.GetString(answer.Body), origin));
            }

            ctx.Response.StatusCode = answer.Status;
            foreach (var (name, value) in answer.Headers)
            {
                if (name == "Content-Type") ctx.Response.ContentType = value;
                else ctx.Response.Headers[name] = value;
            }
            ctx.Response.Headers.CacheControl = "public, max-age=3600";
            await ctx.Response.Body.WriteAsync(outBody, ctx.RequestAborted);
            return Results.Empty;
        });
    }
}
