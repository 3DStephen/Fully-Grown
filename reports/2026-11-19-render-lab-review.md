# Render lab review (T1)

> **Status on 2026-12-01.** Findings 1 and 2 were fixed by T8, and 4, 5, 8 and 10 by T9. T13 takes up the follow-ups from their reviews, including part of 12. The other findings are open. This report was kept out of the public repo until the security findings were fixed. Line numbers refer to the code before those fixes.

Read only. Reviewed `scripts/render-lab/` in Fully-Grown at `main`. Nothing was run: no API keys, no network to the three services, so every service-behavior finding is from reading the code, not from a test. Line numbers are per file.

## Ranked problems

### High

1. **The review server can be driven by any web page you visit, and it spends money.** `review.ts:110` parses the POST body as JSON whatever the content type, and `review.ts:130` listens with no host given (so on all network interfaces) and no token. A web page open in your browser can send a "text/plain" POST to `http://localhost:7788/api/generate` (no preflight check happens for that content type), which calls the paid services with your keys. Fix: listen on `127.0.0.1` only, require `Content-Type: application/json`, and check the `Origin`/`Host` header. Anyone on the same network could also reach it today.
2. **`plant` is never validated, so a request can write files outside `out/`.** `review.ts:112`, `:116`, `:121`, `:122` pass `b.plant` straight to `plantDir` (`lib.ts:71`), which runs `mkdirSync(..., { recursive: true })` and later `saveState` writes `state.json` there. A value like `../../x` creates folders and writes a JSON file anywhere you can write. The same applies to `file` in `review.ts:105` (read side; the URL parser flattens `..` there, but encoded forms are untested). Fix: accept only ids found in `species.json` (or `/^[a-z0-9_]+$/`) and file names matching `/^r\d+-[a-z]+(-\d+)?\.png$/`. Also, `b.provider` (`review.ts:124`) is cast, not checked, and `generate.ts:27` would then crash on an unknown id.

### Medium

3. **Reference-image calls are the least certain part.** `providers.ts:52` sends `input_image` to BFL, and the code comment itself says the field name is unverified. `providers.ts:41` sends the OpenAI edit as JSON with `images:[{image_url}]`; I could not confirm the edits endpoint accepts that shape (it has historically taken multipart form data). Expect "use favorite as reference" to fail or be ignored on these two until tested. Gemini's shape (`providers.ts:23`) looks consistent with its docs.
4. **A missing key still creates a run.** `generate.ts:34` throws when a key is absent, and `generate.ts:44` then writes a metadata file for the failure. Result: one run row per attempt full of red errors, and `nextRun` (`lib.ts:81`) counts those failed runs. If you have only one key, every batch shows two failed columns. Fix: skip services without keys before creating the run, and say so once in the log.
5. **BFL polling and download do not check for HTTP errors.** `providers.ts:56` calls `.json()` on the poll response without checking `res.ok`, and `:58` does the same for the image download. An expired URL or a 429 becomes an obscure "cannot read properties of undefined" error, or the loop spins up to 4 minutes. Fix: check `res.ok` on both and include the status in the message.
6. **Costs are guesses shown as if measured.** `providers.json` `estCostUsd` is a hand-typed figure, and the scoreboard (`review.ts:20`) sums it as "Est. cost". The label says "Est.", which is fair, but the README's "~$0.30" and the per-service numbers have not been checked against any bill. Treat the cost column as not available until one real run is compared with a usage page.
7. **Model ids may not exist.** `providers.json` names `gemini-3.1-flash-image`, `gpt-image-2.5-flare` and `flux-2-pro`. The note says they were current on 2026-11-16, but nobody ran them. The first failure will most likely be a 404 on one of these. Not a code bug, but check each id on the vendor's page before the first batch.

### Low

8. **Silent fallback when `sharp` is missing.** `lib.ts:90` warns and saves the raw service image, so sizes and formats then differ between services (JPEG bytes saved with a `.png` name). The README says sharp is required for uniform input. Fix: fail instead of warning, because a mixed-size set defeats the point of the lab.
9. **`fit: 'cover'` crops.** `lib.ts:88` center-crops any non-square result to 1024 square. All three requests ask for square, so this only matters if a service ignores the size; a crop could cut off the top of a tall tree without any sign. Use `fit: 'contain'` with the background gray, or reject non-square output.
10. **`.env.example` is missing.** `README.md:10` tells you to copy `scripts/render-lab/.env.example`, but the file does not exist, and the root `.gitignore` rule `.env.*` would ignore it even if added. Fix: add `!scripts/render-lab/.env.example` to `.gitignore` and the file with the three key names (`GEMINI_API_KEY`, `OPENAI_API_KEY`, `BFL_API_KEY`, empty).
11. **Prompt size line may contradict the plan rule.** `lib.ts:50`-`:51` writes "about N feet wide and M feet tall" into the prompt. `CLAUDE.md` says "a model or a prompt never decides how big a plant is" and "no size ranges in prompt text". This is one number, not a range, and it comes from the plan, so it is probably within the rule, but it is worth you confirming. The 1.05 ratio is copied by hand (`lib.ts:51`) instead of read from `config.ts`, so the two will drift if the ratio changes.
12. **Unknown plant crashes with a stack trace.** `defaultSubject` throws `unknown species` (`lib.ts`) for a typo in `npm run lab:generate`; the batch aborts before any plant runs. Minor.
13. **Concurrent runs can collide.** `generate.ts` computes `nextRun` once per plant, so two commands (CLI plus review page) on the same plant at once can write the same run number. Unlikely for one user.
14. **No timeouts on `fetch` for Gemini and OpenAI** (`providers.ts:13`). A hung connection holds the review page on "working…" forever. Add `AbortSignal.timeout(...)`.

## What looks right

- Keys travel in headers, not URLs, and error messages cut the response at 400 characters, so keys are not echoed into the stored `.json` files (`providers.ts:15`).
- `out/` and `.env` are git-ignored (`.gitignore`), so images and keys are not committed.
- Every image records the exact prompt, style version, model and time, which makes results traceable.
- The species data lines up: all 11 species have a matching visual entry and none are orphaned.
- No new network hosts beyond the three vendor APIs.

## Not checked

Image quality, the style text itself, whether the services follow it, real costs, real response shapes. All need one run with real keys.

## Suggested follow-up tasks (for you to approve)

- T-a: fix findings 1, 2 (server hardening), small, one branch, tests by hand.
- T-b: fix 4, 5, 8, 10 (error handling and `.env.example`).
