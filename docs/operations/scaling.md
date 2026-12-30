# Running with many users

What limits the platform, what was measured, and what to change on the host when it grows. Measured on 2026-12-30 on one
laptop (12 threads) that ran the database, the API and the simulated users together, with 1,000 academies, 34,000 players
and 647,000 attendance records.

## Measured

| Situation                                                   | Before                       | Now                       |
| ----------------------------------------------------------- | ---------------------------- | ------------------------- |
| Everyday mix of screens, 50 people clicking without a pause | 5-6 requests/second          | 280-300, 95% under 0.3 s  |
| The same, 400 people                                        | errors (503) from 150 people | 370, 95% under 1.2 s      |
| A coach's request (`/auth/me`)                              | 9-14 s                       | 0.01-0.02 s               |
| 200 academies press "finish attendance" at once, each twice | not measured                 | all saved once, under 5 s |
| 200 payments at the same moment                             | 175 failed (503)             | all saved, under 2 s      |
| Quick attendance list of one academy with 1,400 players     | 1.7 s                        | 0.22 s                    |
| Finance dashboard of the same academy                       | 1.65 s                       | under 0.1 s               |
| Server restarted with 60 requests open                      | not handled (cut)            | all 60 answered           |

"Before" for the first three rows is the code of 2026-12-30 before this work, with a lighter mix of screens than "Now". The API used up to 280 MB.

### Second round (2026-12-30): fewer calls per request, a faster web server

Old and new code one after the other on the same laptop, one API instance.

| Measured                                            | Before              | Now                                    |
| --------------------------------------------------- | ------------------- | -------------------------------------- |
| Everyday mix, 50 people clicking without a pause    | 260 requests/second | 359                                    |
| The same, 400 people                                | about 370           | about 445, 95% under 1.1 s             |
| `/auth/me`, asked at every page load                | 252                 | 1,300                                  |
| Players list / groups / quick attendance list       | 263 / 359 / 131     | 420 / 566 / 175                        |
| API calls the web server can pass on (health check) | 527                 | 3,275 with one process, 4,590 with 2   |
| Pages the web server can build (`/login`)           | about 150           | about 220 with 2 processes, 285 with 4 |
| Requests of an open tab nobody touches              | 2 a minute          | 1 every 5 minutes, none when hidden    |

Two API instances on that laptop answered 448 requests/second together against 369 for one: PostgreSQL then used most of
the processor. A second instance gives more on a host where the database has its own processors.

These figures are for one API instance next to its database. Across regions every statement also waits for the network, so
a hosted instance answers fewer requests; measure there before promising a number.

## Settings

| Variable             | Service | Default                                         | Meaning                                                 |
| -------------------- | ------- | ----------------------------------------------- | ------------------------------------------------------- |
| `DATABASE_POOL_SIZE` | API     | 25                                              | Database connections of one instance                    |
| `API_MAX_HEAP_MB`    | API     | 60% of the container's memory, from 384 to 1536 | Memory limit of the Node.js heap                        |
| `KEEP_ALIVE_TIMEOUT` | web     | 75000 (set in the image)                        | Keeps idle connections longer than the proxies in front |
| `WEB_WORKERS`        | web     | 2, or 1 with one processor or under 768 MB      | Web processes in one instance, 1 to 16                  |

`instances x DATABASE_POOL_SIZE` must stay below the database's `max_connections` (usually 100), with room for one more
instance during a deploy: three instances of 25.

## On Railway

1. The API, PostgreSQL and Redis in one region, the one closest to the academies (EU West for Egypt).
2. `sportexus-api`: 2 instances (Settings, Scale), so a restart or a crash of one is not an outage. `REDIS_URL` must be
   set: rate limits and live updates are shared through it.
3. `RAILWAY_DEPLOYMENT_DRAINING_SECONDS=30` on `sportexus-api`: the old version finishes its open requests at a deploy.
4. Health check path `/v1/health/ready`.
5. `sportexus-web` runs two processes by itself, each 150-300 MB. `WEB_WORKERS=1` goes back to one; raise it only when
   the web service is at full CPU.
6. Watch the CPU and the connections of PostgreSQL. A database at full CPU is the next limit; more API instances do not
   help then, a larger database does.

## Rules that keep it fast

- A row-security policy never reads another table without a filter on the current user or academy, and its context
  functions are wrapped in `(SELECT ...)`. `packages/database/tests/rls-performance-boundaries.sql` fails otherwise.
- Inside a transaction pass the open `tx` on; never open a second transaction there. Development logs
  "Transaction opened inside another transaction" with the place.
- No e-mail or other outside call inside a transaction.
- Who is asking is read in one call, `public.request_identity` (`backend/src/modules/auth/request-identity.ts`), at every
  request and never cached, so a suspension or a revoked session counts at once.
- Lists read the columns they send (`select`), not whole rows.
- The `/v1` proxy exists twice with one policy: `frontend/src/server/api-proxy.ts` (production image) and
  `frontend/src/app/v1/[...path]/route.ts` (development, and the fallback). Change both together.
- Totals are counted by the database, not by loading rows.
