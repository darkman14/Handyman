# Board

| ID | Title | Epic | Status |
| --- | --- | --- | --- |
| US-0001 | API rejects calls without a valid sign-in token | E02 | done |
| US-0002 | API identifies the caller and refuses blocked users | E02 | done |
| US-0003 | Seeded users can sign in locally | E02 | done |
| US-0004 | Seeder runs only where it is allowed | E02 | done |
| US-0005 | Seeded workers have trades, coverage and approval state | E02 | done |
| US-0006 | Sample jobs are seeded once | E02 | done |
| US-0007 | Request a sign-in code by phone | E02 | done |
| US-0008 | Sign in with the SMS code | E02 | done |
| US-0009 | Stay signed in and sign out | E02 | done |
| US-0010 | App calls the API as the signed-in user | E02 | done |
| US-0011 | Business tables exist in a locked-down app schema | E01 | done |
| US-0012 | The database refuses duplicates that break core rules | E01 | done |
| US-0013 | A job moves only along the allowed lifecycle | E01 | done |
| US-0014 | A job closes only when both sides have rated | E01 | done |
| US-0015 | Commands save all or nothing and push only after saving | E01 | done |
| US-0016 | Every use case has one handler and reads never write | E01 | done |
| US-0017 | Failures come back as problem details without internals | E01 | done |
| US-0018 | Reference data is in place in every environment | E01 | done |
| US-0019 | Anyone can list the trades | E01 | done |
| US-0020 | Anyone can browse areas level by level | E01 | done |
| US-0021 | New user is taken to onboarding instead of an error | E03 | done |
| US-0022 | New client creates a profile | E03 | done |
| US-0023 | New worker creates a profile with their trades | E03 | done |
| US-0024 | Worker picks the neighborhoods they cover | E03 | done |
| US-0025 | See my profile | E03 | done |
| US-0026 | Edit my name and bio | E03 | done |
| US-0027 | Worker changes trades and coverage | E03 | done |
| US-0057 | Client sees My requests | E04 | done |
| US-0058 | Client posts a repair request | E04 | done |
| US-0059 | Only clients with a profile can post and list requests | E04 | done |
| US-0060 | Client who owes a rating can't post | E04 | done |
| US-0061 | Store code is attached to the client's first request | E04 | done |
| US-0062 | Client opens one of their requests | E04 | done |
| US-0063 | Client adds photos to a request | E04 | done |
| US-0064 | Photo rules are enforced by the API | E04 | done |
| US-0065 | Developer checks, fixes and starts the local stack with one set of scripts | E00 | draft |
| US-0069 | Approved worker sees open jobs that match their trades and neighborhoods | E05 | done |
| US-0070 | Open jobs load 20 at a time | E05 | done |
| US-0071 | Only approved workers can see open jobs and bid | E05 | done |
| US-0072 | Worker sends a bid on an open job | E05 | done |
| US-0073 | Bid rules are enforced by the API | E05 | done |
| US-0074 | Worker who owes a rating can't bid | E05 | done |
| US-0075 | Worker sees My bids | E05 | done |
| US-0076 | Worker withdraws a bid | E05 | done |
| US-0077 | Client hires a worker from the request page | E06 | done |
| US-0078 | Hire rules are enforced by the API | E06 | done |
| US-0079 | Only one outcome wins when a hire races another action | E06 | done |
| US-0080 | Worker opens a job before and after bidding | E06 | done |
| US-0081 | Hired worker sees the full address and calls the client | E06 | done |
| US-0082 | Client sees the hired worker's phone and can call them | E06 | done |
| US-0083 | Client cancels an open request | E07 | done |
| US-0084 | Client cancels after hiring a worker | E07 | done |
| US-0085 | Client or hired worker marks the work as finished | E07 | done |
| US-0086 | Finish and cancel rules are enforced by the API | E07 | done |
| US-0087 | Only one outcome wins when a cancel or finish races another action | E07 | done |
| US-0088 | Client and worker rate each other after the work | E07 | done |
| US-0089 | Rating rules are enforced by the API | E07 | done |
| US-0090 | Ratings are revealed only when both are in | E07 | done |
| US-0091 | The job closes and both averages update, also when ratings arrive together | E07 | done |
| US-0092 | See rating averages on my profile and on bids | E07 | ready |
| US-0093 | Home shows which finished job I still have to rate | E07 | ready |
| US-0094 | Request and bid forms say up front that a rating is due | E07 | ready |
| US-0095 | A missing rating is given automatically after 14 days | E07 | in-progress |
| US-0096 | Hired worker cancels a job they can't do | E07 | done |
| BUG-0001 | Referral code uniqueness bypassed by tab/nbsp/newline padding (US-0012 AC4) | E01 | fixed |
| BUG-0002 | ReadDbContext writes via ExecuteUpdate/ExecuteDelete/ExecuteSql (US-0016 AC4, medium) | E01 | fixed |
| BUG-0003 | AC2 rule misses IServiceProvider / plain DbContext in handlers (US-0016 AC2, low) | E01 | fixed |
| BUG-0004 | ReadDbContext can write after SELECT set_config(read_only off) on an open connection (US-0016 AC4, low) | E01 | accepted-risk |
| BUG-0005 | 415, unknown route and 405 come back with an empty body, no problem+json code (US-0017 AC4, low) | E01 | fixed |
| BUG-0006 | [RegularExpression] validation message echoes the regex pattern (US-0017 AC4, low) | E01 | fixed |
| BUG-0007 | Nested request objects are not validated (US-0017 AC4, low) | E01 | fixed |
| BUG-0008 | Job has no concurrency token; real concurrent saves never raise a conflict (US-0017 AC2, medium) | E01 | verified |
| BUG-0010 | Parallel ratings by both parties leave the job Done, not Closed; xmin cannot detect it (US-0017 AC2, medium) | E01 | closed |
| BUG-0009 | Flaky backend tests: container start timeout and a timing-sensitive US_0012 test (test reliability, medium) | E01 | fixed |
| BUG-0011 | ReferenceData migration aborts when areas has duplicate parent names (US-0018 AC5, medium) | E01 | verified |
| BUG-0012 | ReferenceData Down deletes a foreign neighborhood on a reference id and fails on child areas (US-0018 AC4, low) | E01 | fixed |
| BUG-0013 | JWKS download has no short timeout and runs under a lock; a hanging Supabase stalls bearer-token requests incl. public ones (US-0019 AC5, low) | E01 | fixed |
| BUG-0014 | GET /areas accepts +1, 0001, -0 as ids; padded id is 400 but all-blank is top level (US-0020 AC5, low) | E01 | open |
| BUG-0015 | Frontend Jest: one test fails on a cold first run, passes on rerun (low) | - | fixed |
| BUG-0016 | All-zero GUID `sub` is accepted as a signed-in user (US-0001 AC4, low) | E02 | fixed |
| BUG-0017 | Empty `Seed:Enabled` value crashes API startup (US-0004 AC2, medium) | E02 | fixed |
| BUG-0018 | Concurrent hosts can duplicate the sample jobs (US-0006 AC5, low) | E02 | fixed |
| BUG-0019 | Real local Supabase tokens get 401: issuer is 127.0.0.1, API expects the configured Url (US-0003 AC4, medium) | E02 | fixed |
| BUG-0020 | Pressing Enter in the phone field does not submit the sign-in form (US-0007 AC2, low) | E02 | fixed |
| BUG-0021 | Send code loading state is not exposed as aria-busy (US-0007 AC2, low) | E02 | fixed |
| BUG-0022 | Phone validation message is not announced and not tied to the field (US-0007 AC3, medium) | E02 | fixed |
| BUG-0023 | Stack header shows raw route names "index" and "code" (US-0007 AC1, low) | E02 | fixed |
| BUG-0024 | /code without a phone shows an empty number instead of redirecting (US-0007 AC2, low) | E02 | fixed |
| BUG-0025 | Protected home screen is mounted in the DOM behind the loading overlay while signed out (US-0009 AC2, low; partly fixed: now inert, still mounted) | E02 | fixed |
| BUG-0026 | Web e2e against the Metro dev server takes ~25 s per page load and flakes (low) | E02 | open |
| BUG-0027 | 401 has an empty body; contract and story promise problem+json code `unauthorized` (US-0010 AC3, low) | E02 | fixed |
| BUG-0028 | Blocked screen leaves the covered home screen focusable and readable (US-0010 AC4, medium) | E02 | fixed |
| BUG-0029 | Blocked screen crashes the web app to a blank page, findNodeHandle unsupported on web (US-0010 AC4, high) | E02 | fixed |
| BUG-0030 | US-0009 open-redirect e2e tests hit the real OTP rate limit when the full suite runs (US-0009 AC2, low) | E02 | fixed |
| BUG-0031 | Blocked user redirect loop: GET /api/me called hundreds of times (US-0010 AC4, high) | E02 | fixed |
| BUG-0032 | HomeApi AC1 test raced the response; leaked Query timers kept Jest alive (US-0010 AC1, low) | E02 | fixed |
| BUG-0038 | AC2 rule misses IServiceScopeFactory, interface-typed helpers, helper IServiceProvider, DbContext subclasses (US-0016 AC2, low) | E01 | fixed |
| BUG-0034 | ReferenceData Down deletes foreign areas that only share names with reference rows (US-0018 AC4, low) | E01 | fixed |
| BUG-0035 | JwksCache replaces good keys with a valid but empty key set (US-0019 AC5, low) | E01 | fixed |
| BUG-0036 | Requests during the first JWKS download get 401 (US-0019 AC5, low) | E01 | fixed |
| BUG-0037 | ReadDbContext writes via COMMIT inside a SELECT command or a new transaction after a set_config bypass (US-0016 AC4, medium) | E01 | accepted-risk |
| BUG-0039 | JwksCache can download twice when concurrent callers race (US-0019 AC5, low) | E01 | fixed |
| BUG-0040 | Seed-lock test counts other databases' advisory locks and flakes in parallel runs (US-0004 AC2, low) | E02 | fixed |
| BUG-0041 | Jest prints "worker failed to exit gracefully" on every full run (US-0010, low) | E02 | fixed |
| BUG-0042 | GET /api/me is called twice right after sign-in; four US-0010 e2e tests (5xx, network error) fail (US-0021 AC1, medium) | E03 | fixed |
| BUG-0043 | US-0010 e2e tests flake after US-0021, blocked tests stay on "/" (US-0021 AC5, low) | E03 | fixed |
| BUG-0044 | Unknown URL shows the Expo "Unmatched Route" page with a Sitemap link to every user (US-0021 AC2, low) | E03 | fixed |
| BUG-0045 | US-0007 AC2 real-Supabase e2e test hits the per-number OTP rate limit on Ana's number (US-0007 AC2, low) | E01 | fixed |
| BUG-0046 | A NUL character in name or bio makes PUT /api/me answer 500 instead of 400 (US-0022 AC3, medium) | E03 | fixed |
| BUG-0047 | Name accepts zero-width characters and line breaks, so "a" + zero-width space passes the 2-character minimum (US-0022 AC3, low) | E03 | fixed |
| BUG-0048 | The trades and coverage save sends no name and the API answers 400 name, so it always fails (US-0027 AC2, high) | E03 | fixed |
| BUG-0049 | A server 400 naming name shows the generic error instead of an error on the name field in onboarding (US-0022 AC3, low) | E03 | fixed |
| BUG-0050 | Checkbox state (checked, partly, expanded) is not exposed to assistive technology on web (US-0024 AC2, medium) | E03 | fixed |
| BUG-0051 | Space does not toggle a focused checkbox on web, only Enter does (US-0023 AC2, medium) | E03 | fixed |
| BUG-0052 | Enter in the name field does nothing on the worker edit profile form (US-0026 AC1, low) | E03 | fixed |
| BUG-0053 | "Changes saved" is kept in the URL and shows again after a reload (US-0026 AC1, low) | E03 | fixed |
| BUG-0054 | A client opening /profile-work sees "Something went wrong. Try again." with no way to retry (US-0027 AC5, low) | E03 | fixed |
| BUG-0055 | Escape does not close the confirm dialog on web (US-0027 AC6, low) | E03 | fixed |
| BUG-0056 | Profile.test "AC1 shows a loading state" races the profile fetch and fails on a fast CI run (US-0025 AC1, medium) | E03 | fixed |
| BUG-0057 | One photo whose file is missing from Storage makes GET /api/jobs/{id} answer 500 (US-0063 AC3, medium) | E04 | fixed |
| BUG-0058 | Invisible letters (Hangul filler, braille blank) pass the title and street rules (US-0058 AC5, low) | E04 | fixed |
| BUG-0059 | Invisible character in the house number is rejected with "at most 10 characters" (US-0058 AC5, low) | E04 | fixed |
| BUG-0060 | createdAt in the POST /api/jobs answer has 100 ns precision, later reads have microseconds (US-0058 AC1, low) | E04 | fixed |
| BUG-0061 | A PDF uploaded as image/jpeg is accepted as a photo, file content is never checked (US-0064 AC4, medium) | E04 | fixed |
| BUG-0062 | Seed-lock takeover test (BUGFIX_Bug0018) failed once in a full run, flaky (US-0004 AC2, low) | E02 | fixed |
| BUG-0063 | On the request page "You can add up to 5 photos." never shows when the picked photos fill the last slots (US-0063 AC1, low) | E04 | fixed |
| BUG-0064 | A non-image file (text, PDF) picked as a photo on web shows "Something went wrong" instead of the file message (US-0064 AC4, low) | E04 | fixed |
| BUG-0065 | A server error while adding photos on the request page says "1 photo couldn't be uploaded" instead of "Something went wrong. Try again." (US-0064 AC4, low) | E04 | fixed |
| BUG-0066 | After a post whose photo uploads all fail, the home banner intermittently shows plain "Request posted" (US-0063 AC3, medium) | E04 | fixed |
| BUG-0067 | Tapping Post request while picked photos are still being shrunk posts the request without them (US-0063 AC2, medium) | E04 | fixed |
| BUG-0068 | An SVG picked on web is stored as a JPEG photo instead of being refused (US-0064 AC4, low) | E04 | fixed |
| BUG-0069 | A cursor from another list is accepted by Open jobs and My bids instead of 400 (US-0070 AC3, low) | E05 | fixed |
| BUG-0070 | Bid window shorter than 1 microsecond gives 500 instead of 400 (US-0073 AC1, low) | E05 | fixed |
| BUG-0071 | Backend tests that sign in fail with 401 when appsettings.Local.json sets Supabase:Issuer (test infra, low) | E01 | fixed |
| BUG-0072 | A non-integer or wrongly typed bid amount is 400 but the answer does not name the field (US-0073 AC1, low) | E05 | fixed |
| BUG-0073 | A wrongly typed bid body from a worker who owes a rating gets 400 instead of 409 rating_pending (US-0074 AC2, low) | E05 | fixed |
| BUG-0074 | One backend test failed once in a full run, not reproduced in 4 runs (US-0072 AC1, low) | E05 | not-reproduced |
| BUG-0100 | A worker who opens the client route /requests/<id> sees a broken request page ("undefined" house number, "Bids (0)", "Add photos") (US-0080 AC5, low) | E06 | closed |
| BUG-0101 | Cancel by a rejected or withdrawn bidder on a job no longer Open answers 403 not_allowed, spec says 404 job_not_found (US-0086 AC3, medium) | E07 | closed |
| BUG-0102 | My bids label for the accepted bid on a Done job changed from "Hired" to "Job finished", US-0075 AC1 spec fails (US-0085 AC3, low) | E07 | closed |
| BUG-0103 | Flaky backend tests: random test phone numbers collide on ix_users_phone (23505), found on PR #45 (medium) | E06 | closed |
| BUG-0104 | Space does not pick the focused star in the rating form on web, only Enter and arrows do (US-0088 AC1, medium) | E07 | closed |
| BUG-0105 | Rating form counts UTF-16 units: 300 emoji are refused as over 500 characters, the API accepts them (US-0088 AC4, low) | E07 | closed |
