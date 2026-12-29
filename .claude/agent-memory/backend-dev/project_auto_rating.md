---
name: auto-rating-design
description: US-0095 automatic rating runner, TimeProvider clock and how tests drive it
metadata:
  type: project
---

`AutoRatingRunner.RunOnce()` (singleton, Features/Jobs/AutoRating.cs) does the work; `AutoRatingService` only schedules it. Clock is the built-in `TimeProvider` (registered with TryAddSingleton); ApiFactory swaps in `TestClock` (`factory.Clock.Freeze(moment)` / `Reset()`) and sets `AutoRating:Enabled=false`.

**Why:** the hourly service must not close jobs behind other tests' backs, and tests must not wait for real time.
**How to apply:** in tests call `factory.Services.GetRequiredService<AutoRatingRunner>().RunOnce()`; assert on your own job ids (the runner closes every overdue job in the shared DB). Reset the clock in the test class constructor. A job with a bogus AcceptedBidId is an easy way to make one job fail.
