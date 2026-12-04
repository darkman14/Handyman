---
id: BUG-0027
title: 401 answers with an empty body, but the contract and story promise problem+json with code `unauthorized`
story: US-0010
criterion: AC3
severity: low
status: fixed
found-by: qa-api
---

## Steps to reproduce
1. `curl -i http://localhost:5080/api/me` (no token), or with a garbage or expired token.

## Expected
Per `docs/api/Handyman.Api.json` and the story's API contract: 401 with `application/problem+json` and `code: "unauthorized"`.

## Actual
`401`, `Content-Length: 0`, only `WWW-Authenticate: Bearer`. No body, no content type, no `code`. The contract is therefore not truthful for the missing/invalid/expired-token case (`unauthorized` is only produced for a validly signed token whose `sub` is not a GUID, via `UnauthorizedAccessException`).

## Evidence
- Passing pin test (KNOWN_GAP): `US_0010_AppCallsApiAsSignedInUserTests.KNOWN_GAP_BUG_0027_401_has_no_problem_json_body_and_no_code`
- The app (US-0010 AC3) reacts to the status 401 only, so the user-visible behaviour is not affected.

## Suggested fix (optional)
Add a JwtBearer `OnChallenge` handler (or `StatusCodePages`) that writes `ApiExceptionHandler.ProblemFor(401, "unauthorized", ...)`; or narrow the contract text to "401, empty body". When fixed, flip the pin test to assert problem+json and `code`.
