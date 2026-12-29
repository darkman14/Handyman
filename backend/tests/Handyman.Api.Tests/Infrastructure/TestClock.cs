namespace Handyman.Api.Tests.Infrastructure;

/// <summary>Real time until a test calls <see cref="Freeze"/>; then exactly that moment. Nothing waits for real time.</summary>
public sealed class TestClock : TimeProvider
{
    private long _frozenUtcTicks = long.MinValue;

    public override DateTimeOffset GetUtcNow() =>
        Interlocked.Read(ref _frozenUtcTicks) is var t && t != long.MinValue ? new DateTimeOffset(t, TimeSpan.Zero) : System.GetUtcNow();

    /// <summary>From now on the API sees exactly this moment as "now".</summary>
    public void Freeze(DateTimeOffset moment) => Interlocked.Exchange(ref _frozenUtcTicks, moment.UtcTicks);

    public void Reset() => Interlocked.Exchange(ref _frozenUtcTicks, long.MinValue);
}
