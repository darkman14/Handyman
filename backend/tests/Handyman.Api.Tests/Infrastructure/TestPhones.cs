namespace Handyman.Api.Tests.Infrastructure;

/// <summary>
/// Collision-free phone numbers for tests. One process-wide counter (thread-safe), so two calls never return
/// the same number, whatever test class or thread asks. Prefix 38167 never matches the seeded 3816000001xx/2xx/3xx/999 numbers.
/// </summary>
public static class TestPhones
{
    private static long counter = 1_000_000;

    private static long NextSuffix()
    {
        var n = Interlocked.Increment(ref counter);
        if (n > 9_999_999) throw new InvalidOperationException("Test phone range exhausted.");
        return n;
    }

    /// <summary>E.164 with a leading plus, e.g. +381671000001.</summary>
    public static string Next() => "+38167" + NextSuffix();

    /// <summary>Digits only, as Supabase stores them, e.g. 381671000001.</summary>
    public static string NextDigits() => "38167" + NextSuffix();
}
