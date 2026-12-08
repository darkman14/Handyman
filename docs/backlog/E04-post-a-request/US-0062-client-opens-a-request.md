---
id: US-0062
title: Client opens one of their requests
epic: E04
feature: F04.2
status: draft
---

## Story
As a client, I want to open a request I posted and see exactly what I sent, including my full address, so that I can check that workers got the right details.

## Acceptance criteria
- **AC1** Given I am Ana, when I tap "#n Dishwasher does not drain" in My requests, then the request page shows the number, title, status "Open", trade Appliance repair, posted date, the full description, "2 bids" and the full address. That is "Njegoševa 24", "Entrance 2, floor 3, apartment 12", "Čubura, Vračar" and the note "Ring the bell marked Marković; the gate code is 1234."
- **AC2** Given a request I posted without entrance, floor, apartment or note, when I open it, then only the fields I filled are shown, with no empty labels or "null".
- **AC3** Given I open a request page by its URL (web reload or a shared link), when it is my request, then it loads the same as from the list. When the id belongs to another client's job or to no job, then I see "We couldn't find this request." with "Back to My requests", and nothing of the other client's job is shown.
- **AC4** Given the data is slow or the call fails, when the page loads, then I see a loading state, and on failure "Something went wrong. Try again." with "Try again".

## Business rules
- The client always sees every address field of their own job (workflow.md section 2, Address visibility).
- A client sees only their own jobs (workflow.md section 4, `GET /jobs/mine`; section 2 rules). Another client's job looks the same as a missing one (`job_not_found` style, workflow.md section 4 error codes); it never shows its content.
- Job number "#n" (E01 decision 2026-11-10); status labels as in US-0057 AC5.

## UI notes
- Route like `/requests/[id]`, opened from a My requests row (rows become tappable in this story). Header "Request #n", "Back" to My requests.
- Sections: title + status badge; "Appliance repair · posted 8 Dec 2026"; "Problem" (description, full text); "Address" (street + house number, the "Entrance … floor … apartment …" line only with the parts that exist, neighborhood + municipality, note); "Bids" with the count ("No bids yet" / "1 bid" / "2 bids"). Bid details come in E06; photos are added to this page in US-0063.
- States: loading, error ("Something went wrong. Try again." + "Try again"), not found ("We couldn't find this request." + "Back to My requests").
- Strings in `src/i18n/en.ts` (`requests` group); `src/ui` components and `theme.ts` tokens only; data through TanStack Query hooks in `src/features/requests`. Where the data comes from (the My requests list or a per-job call) is decided by backend-dev and frontend-dev in the contract step.

## Out of scope
- Bid list and hire (E06), cancel/finish/rate (E07), editing the request.
- Photos (US-0063).
- Worker view of a job (E05/E06).

## Test notes
- Seeded users: Ana Marković +381600000201 (all address fields filled), Milan Kostić +381600000202 (opens Ana's request URL: not found), Ivana Nikolić +381600000203 (Done request, status "Finished"); Petar Stojanović +381600000204 after posting a request with only the required fields (AC2).
- Edge cases: an id that isn't a valid id format, a random id, Milan's job id while signed in as Ana; a very long description and note wrap; reload on the page in the web build; Back from a deep link with no history goes to My requests; screen reader reads the address in a sensible order.

## Open questions
- none

## Dependencies
- Depends on US-0057 (My requests list). US-0058 makes requests without optional fields possible (AC2).

## API contract
<Filled by backend-dev in contract mode: endpoints, request/response shapes, error codes.>

## QA results
| Criterion | API (qa-api) | App (qa-app) |
| --- | --- | --- |
| AC1 | | |
| AC2 | | |
| AC3 | | |
| AC4 | | |

## Dev notes
