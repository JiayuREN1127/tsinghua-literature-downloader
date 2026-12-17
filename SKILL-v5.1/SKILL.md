---
name: tsinghua-literature-downloader
description: Download and organize academic PDFs through the user's logged-in Tsinghua Library, WebVPN, Primo, publisher, or Chrome session. Use for institutional literature downloads, grouped retries, and PDF acquisition checks.
metadata:
  compatibility: Requires user-authenticated Chrome, remote debugging permission, Node.js 22+, Python 3 and PyMuPDF. Uses only user-authorized access.
  version: "5.1.0"
---

# Tsinghua institutional PDF downloads

## Check for updates once per session

Before the first task action in each session, read this file's `metadata.version` and check the latest published release at https://github.com/JiayuREN1127/tsinghua-literature-downloader/releases/latest (or the public GitHub latest-release API). Compare version numbers after removing the release tag's optional `v` prefix. If a newer version exists, tell the user the local version, latest version and release link, and ask whether to upgrade. Do not install or overwrite anything without their decision; continue with the local version if they decline. If the check fails, briefly report that it could not be completed and continue with the local version. Check only once per session, not before every database group or paper. This is a session-start check, not permission to create a watcher or recurring automation.

## Access and network boundaries

Use only the user's authorized institutional access. The user logs into Tsinghua Library / WebVPN / Primo and enables Chrome remote debugging. Run `node start.js` only if the local proxy is not already available; check `/health` first.

- Do not bypass paywalls, DRM, CAPTCHA, OTP, verification or login gates, or use pirate mirrors. Record unavailable authorized access.
- Do not read/export passwords, cookies, local storage, profiles or session files. Use the authenticated browser page; never ask for credentials in chat.
- CAPTCHA, Turnstile, QR, SMS/OTP and publisher verification belong to the user. If Tsinghua CAS is already filled and the user explicitly authorizes its login button, click once without reading credentials.
- Optional FlareSolverr is limited to authorized Cloudflare JS challenge work, not human verification. Do not extract/inject cookies; hand off when browser verification is required.
- Every local listener must bind to `127.0.0.1` or a single explicitly approved private VM-bridge address. Never use all-interface bindings (`0.0.0.0`, `*`, `::`, or unspecified address).
- Never relay the user's VPN/proxy outward via socat, firewall rules, SSH forwarding, nginx or any other mechanism. Never expose it to campus/shared networks.
- Authorized FlareSolverr Docker mapping: `-p 127.0.0.1:8191:8191`, never bare `-p 8191:8191`. Fix networking with `host.docker.internal:<proxy-port>` or DNS, not a proxy relay.
- Before a background listener starts, state and verify its port and bind address. Track and stop processes started for this run at handoff/error; do not kill pre-existing user services.

## Run the queue by default

1. Confirm scope from the supplied files. Check existing PDFs by DOI/title. Ask only about material ambiguity. For missing DOIs use exact-title Primo lookup. Include first-author surname (author), publication year and journal whenever available. Create an input array as described in [README.md](README.md). Keep original files untouched.
2. Check the proxy health and use the v5.1 queue (health.queueV51 must be true) below. Use a fresh directory. Never restart an unrelated service. No need to ask for parallelism unless the user requests it.
3. Alma comes first for every DOI. Use coverage dates to exclude known gaps. A DOI prefix or an institutional banner alone is insufficient evidence of entitlement. For unsupported services, inspect the remaining lawful holdings and Primo before reporting exhaustion. Never use unauthorized routes from historical files.
4. Start preflight on all selected platforms by default. Report incremental warmup results and consolidate outstanding manual actions. Each platform must independently pass a real PDF canary before its batch. Do not wait for unrelated platforms. Alma handoffs are serialized until the destination provider is reached. Native downloads run one at a time, direct EBSCO and SAGE transfers can overlap.
5. Budget 120 seconds of active work per paper. Do not charge transfer queue or handoff wait. Move to another confirmed holding on failure. Two consecutive identical technical errors pause the affected provider for this run. Never infer denial from a timeout. User verification blocks only the affected platform. Do not ask for routine retry decisions or automatically loop retry files.
6. Protect original user tabs and one needed verification tab per platform. Release task-owned articles after processing, including failed redirects and duplicate errors after recording their cause. Reserve one of the 15 task slots for native PDF navigation. Proxy exit never closes tabs. Stop only services started for this task.
7. Review results.json and download-log.tsv. Accept a matching DOI with strong title evidence, or a complete title with author and publication year when the DOI is absent. Attempt local Tesseract OCR for scans when available. Keep ambiguous files for review. Quarantine conflicts and invalid PDFs separately. Never report unverified files as delivered. Log aggregate route experience locally only. No PDFs, session URLs, manifests or local history in releases.

```bash
node scripts/download-queue.mjs --manifest papers.json --out new-run --parallel 10
```

## Manual handling of additional authorized providers

Use the same preflight, PDF and time gates for services outside the automated queue. Inspect only the relevant strategy row and dated publisher lesson. Use compact probe results and never dump HTML or browser state. The current queue and safety rules supersede historical instructions to stop a whole batch, close auth tabs or route by DOI alone.

## Fixed strategies

Read the platform's latest dated lesson before execution. For conflicting execution guidance with the same scope, the **newer dated lesson wins**. Synchronize its action and manifest promptly. Keep one fixed method per database/subtype; do not silently cycle through methods.

| Database | Fixed action | Conditions |
|---|---|---|
| ScienceDirect | `--publisher sciencedirect --arg pii=<PII>`: extract actual matching View PDF href, open it in a new tab, monitor native Downloads | Direct-link navigation is the user's first choice. Three serial navigations in one warmed tab produced verified PDFs, but the user prefers a new tab per paper for diagnosis. Article-context fetch returned HTML in the latest test; older CDN-context fetch successes do not replace this choice. Article and PDF domains may need separate human verification. Do not guess per-paper parameters or reuse expired CDN signatures. Release successful task tabs after verification. Preserve human verification pages. |
| EBSCO | `--publisher ebsco`: fetch observed CDS resource in viewer context with credentials omitted | Viewer loading itself exposes CDS URL; no download button needed. Byte-identical result on 2026-10-16. Do not navigate to CDS first. |
| Taylor & Francis | `--publisher tandfonline --arg doi=<DOI>`: native `/doi/pdf/<DOI>?download=true` in new tab | 2026-10-16 fetch returned article HTML; native direct link succeeded. |
| ProQuest | `--publisher proquest`: click PFT or OBJ download anchor | Use the observed PFT or OBJ PDF anchor. |
| IEEE | `--publisher ieee`: fetch getPDF iframe source from stamp.jsp | Open stamp.jsp from article first. Native stampPDF/getPDF.jsp also worked; existing iframe fetch stays preferred. Client access metadata alone does not establish denial. |
| Springer | `--publisher springer --arg doi=<DOI>`: native `/content/pdf/<DOI>.pdf` | Direct link verified this run. |
| Royal Society | `--publisher royalsociety --arg doi=<DOI>`: extract article-pdf link, native new tab | Extract per-paper resource number; never guess it. |
| Oxford Academic | `--publisher oxford`: extract article-pdf link, native new tab | Older LWW DOI may redirect here. |
| AUA Journals | `--publisher aua --arg doi=<DOI>`: native `/doi/pdf/<DOI>?download=true` | Endpoint manually verified; automated canary required. epdf alone did not download. |
| Ovid | `--publisher ovid`: click `button.omni-article-tool__pdf` | P1145 button download worked; P2107 direct-link automation was not established. |
| Wiley subscription | `--publisher wiley --arg doi=<DOI>`: native pdfdirect | Keep documented navigation strategy; fix stale fetch action. |
| SAGE | `--publisher sage`: fetch domestic cnpereading.com mirror | Retain existing strategy, not journals.sagepub.com. |
| JSTOR | `--publisher jstor`: monitor native download before opening the observed stable PDF link | Click the terms button once only if it appears and no transfer has started. |
| Annual Reviews | `--publisher annualreviews`: POST deliver/fulltext | Retain existing strategy. |
| Nature | `--publisher nature`: click visible Download PDF | Requires access; retain existing strategy. |

`strategies.tsv` records method, last-tested date, update date and evidence scope. Manual download and mocked tests are not automated live canaries. Unretested strategies keep their prior evidence status.

## Browser interfaces and concise inspection

Proxy: `http://127.0.0.1:3456`; Node.js 22+.

| Endpoint | Method | Purpose |
|---|---|---|
| `/health`, `/targets` | GET | Health / tab inventory |
| `/new` | POST URL in body | New background tab |
| `/navigate?target=<id>` | POST URL in body | Navigate existing tab |
| `/info?target=<id>` | GET | Title, URL, readiness |
| `/eval?target=<id>` | POST JS in body | Compact result/action |
| `/clickAt?target=<id>` | POST selector in body | Visible element click |
| `/close?target=<id>` | GET | Close only a tab created by this proxy instance |

Use `scripts/probe.mjs --list` and matching probes first. Custom evals return compact JSON (normally <=500 bytes), capped arrays and short strings; never dump HTML/unbounded text. PDF byte transfer stays inside scripts, not agent output. Use known endpoints, not guessed `/tabs` or `/json`.

Primo: `https://tsinghua-primo.hosted.exlibrisgroup.com.cn/primo-explore/search?vid=86THU&lang=zh_CN`, exact DOI/title search. Alma: `https://tsinghua.alma.exlibrisgroup.com.cn/view/uresolver/86THU_INST/openurl?rft_id=info:doi/<DOI>&svc_dat=single_service`. Pass navigation URLs in POST bodies to preserve query/fragments; settle within the budget.

```bash
node scripts/get-pdf.mjs --target "$TAB" --publisher ebsco --out paper.pdf --timeout "$REMAINING" --keep-target
python3 scripts/reconcile-pdfs.py --manifest manifest.json --log download-log.tsv
```

The manifest is a JSON array of `{id,title,doi,path,source_database,source_url,status,failure_reason}`; paths are absolute or relative to its directory. Optional `action`, `trigger` (automatic/manual), and `attempts` (compact action/reason records) are retained in the single final log. Record stable source URLs, not signed URLs with transient access parameters. Reconciliation reports mismatches for correction without renaming/deleting automatically.

## Lessons and handoff

After a validated fix append a dated scoped lesson immediately, update the action and manifest, and distinguish live/manual/mocked/historical evidence. Preserve historical lessons; newer applicable guidance takes precedence. Never claim a platform was live-retested just because its implementation changed.

At handoff report per-group totals, reasons for exceptions, N, any staggered opening, and the action needing user attention. Give concise updates before actions and whenever results change the next step.
