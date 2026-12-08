# Security Summary

**Reviewed Files**: 31  
**Issues Resolved**: 8

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Outbound AI Service SSRF & Redirect Bypass | `server/services/visionEngine.ts` | 30–90, 141–166 | Outbound endpoint validation allowed wildcard bind hosts (`0.0.0.0`, `::`), link-local IPv6 (`fe80:*`), embedded credentials (`user:pass@`), and automatic HTTP redirect following on `fetch`. | High | Fixed | Blocked metadata, wildcard, link-local IPv4/IPv6, credentialed URLs, and URLs over 2,048 characters in `validateVisionEndpointUrl()`; added `redirect: 'manual'` on outbound inference and `/health` fetches to block 3xx redirects. |
| AI Model Activation Without Configured Endpoint | `server/routes/api.ts` | 744–758 | `PUT /api/ai-models/:id` allowed setting `status: 'active'` with an empty `endpointUrl`, and skipped strict validation on `framework`, `minConfidence`, `validatedSamples`, and `validatedAccuracy`. | High | Fixed | Rejected `status: 'active'` when `endpointUrl` is empty with HTTP 400 and enforced allowed enum/numeric bounds on model updates. |
| Pre-Trial Checklist Gate Bypass | `server/routes/api.ts` | 899–928 | `POST /api/checklists` persisted client-supplied `offlineShadowTrialApproved` and `productionAiApproved` booleans even if critical safety items failed or items remained pending. | High | Fixed | Recomputed checklist readiness server-side with `calculateChecklistSummary()` and rejected unauthorized trial or production approval flags with HTTP 400. |
| PLC Safety Lock & Arbitrary Settings Overwrite | `server/routes/api.ts` | 1026–1068 | `PUT /api/settings` was not restricted to safe configuration keys and could accept arbitrary keys or attempts to alter `plc_integration_enabled` / `plc_mode`. | High | Fixed | Restricted `PUT /api/settings` to an explicit allowlist (`python_ai_base_url`, `default_operator`, `plant_name`), returned HTTP 403 when attempting to enable PLC auto-reject or touch `plc_mode`, and validated `python_ai_base_url` via `validateVisionEndpointUrl()`. |
| CSV Formula Injection in Inspection History Export | `src/pages/InspectionHistoryPage.tsx` | 64–95 | CSV export concatenated raw cell values without neutralizing leading formula characters (`=`, `+`, `-`, `@`, `\t`, `\r`). | Medium | Fixed | Routed all exported cells through shared `escapeCsvCell()` so formula prefixes are neutralized with a leading apostrophe and properly CSV-quoted. |
| Unvalidated Record Payloads, Missing FK Checks & Non-Atomic Writes | `server/routes/api.ts` | 59–78, 128–158, 247–379 | Multi-table inserts/updates (`InspectionRecords` + `InspectionImages` + `PalletCountingRecords` + audit logs) ran outside SQLite transactions and trusted arbitrary `lineId`, `imageDataUrl`, and numeric values. | Medium | Fixed | Wrapped multi-step database writes in `BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK` transactions, enforced `productionLineExists(lineId)`, validated image data URLs (MIME + 15MB cap), bounded confidence `[0, 1]` and non-negative timings, and validated camera RTSP/bridge URLs. |
| Missing Security Headers & Unhandled Malformed JSON Errors | `server.ts` | 15–40 | Express exposed `X-Powered-By`, lacked baseline `nosniff` / `Referrer-Policy` headers, and lacked structured 400/500 error middleware. | Low | Fixed | Disabled `x-powered-by`, added `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `Permissions-Policy: camera=(self)`, and added structured 400/500 JSON error middleware. |
| Hardware Camera ID `OverconstrainedError` | `src/hooks/useCamera.ts` | 29–52, 147–158 | Database default camera placeholder `'cam-usb-default'` was passed directly as `{ deviceId: { exact: 'cam-usb-default' } }` to `getUserMedia()`, failing on real browser hardware. | Medium | Fixed | Normalized `'cam-usb-default'` to empty string and only applied `{ deviceId: { exact: candidateId } }` when matching an enumerated hardware `videoinput` device. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| SQL Injection Prevention | `server/db.ts`, `server/routes/api.ts` | All queries and dynamic filters use parameterized prepared statements (`?` placeholders) rather than string interpolation. |
| No Simulated AI / No Auto-OK Fallback | `server/services/visionEngine.ts`, `src/utils/inspectionLogic.ts` | Missing AI models, unreachable inference servers, uncalibrated pixel tolerances, missing master references, or blank frames strictly return `REVIEW`, `HOLD`, or `ERROR` (`OK` is never fabricated). |
| No Millimeter Reporting Without Calibration | `src/utils/inspectionLogic.ts`, `server/services/visionEngine.ts` | `validateCalibration()` suppresses all millimeter outputs (`deviationMm: null`) until positive reference pixel/millimeter calibration is configured. |
| Dependency Supply Chain | `package.json`, `bun.lock` | `bun audit` checked all 261 packages with 0 known vulnerabilities. |
| Authentication & Role Access (Deployment Boundary) | `server/db.ts`, `server/routes/api.ts` | Note: A `Users` table exists for future internal factory server deployment; the current single-station local preview runs without login/session middleware, so API routes do not yet enforce user sign-in or RBAC. Needs Follow-Up before multi-user network deployment. |

---

## PoC Verification

### 1. Outbound SSRF & Redirect Pivot Against Cloud Metadata / Wildcard Hosts

#### Summary
| Field | Value |
|---|---|
| Issue Type | Server-Side Request Forgery & Redirect Pivot |
| Impact | High |
| Affected File | `server/services/visionEngine.ts:30-90,141-166` |
| Test Scenario | `PUT /api/ai-models/mdl-fin-damage` with `endpointUrl: "http://169.254.169.254/latest/meta-data/"` and unit tests for `http://0.0.0.0:8000/inspect`, `http://[::]:8000/inspect`, `http://user:pass@127.0.0.1:8000/inspect`, and `https://evil.example.com/inspect`. |

#### How It Was Fixed
Added `isBlockedInternalOrMetadataHost()` and tightened `validateVisionEndpointUrl()` to reject metadata, wildcard, link-local, credentialed, oversized, and non-allowlisted URLs, plus `redirect: 'manual'` in `callExternalVisionService()` and `/api/ai-models/:id/test`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Untrusted `endpointUrl` enters `PUT /api/ai-models/:id` (`server/routes/api.ts:747-752`) or `callExternalVisionService()` (`server/services/visionEngine.ts:141-144`). | Routed into URL validator |
| 2 | `validateVisionEndpointUrl()` (`server/services/visionEngine.ts:52-89`) checks length, protocol, credentials (`parsed.username || parsed.password`), `isBlockedInternalOrMetadataHost()`, and `INTERNAL_AI_ALLOWLIST`. | Rejects `169.254.169.254`, `0.0.0.0`, `::`, `user:pass@`, and external domains |
| 3 | For allowlisted endpoints, `fetch(..., { redirect: 'manual' })` checks `response.status >= 300 && response.status < 400` (`server/services/visionEngine.ts:152,164-166`). | **Handled Safely** (HTTP 400 / blocked redirect) |

#### Conclusion
**Fix Verified** — Confirmed by automated unit and API tests (`npm test`, tests 1 and 3 passing).

---

### 2. Activating an AI Model Without an Endpoint URL

#### Summary
| Field | Value |
|---|---|
| Issue Type | Business Logic & Fail-Safe Integrity Bypass |
| Impact | High |
| Affected File | `server/routes/api.ts:744-758` |
| Test Scenario | `PUT /api/ai-models/mdl-fin-damage` with `{ "status": "active", "endpointUrl": "" }` (tested both via API integration test and Chromium UI). |

#### How It Was Fixed
Before updating `AIModels`, the handler checks `nextEndpointUrl`: if empty while `nextStatus === 'active'`, it immediately returns HTTP 400 before writing to SQLite.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request reaches `PUT /api/ai-models/:id` (`server/routes/api.ts:705`). | Input enters handler |
| 2 | `nextEndpointUrl` resolves to `""` and `nextStatus` is `'active'` (`server/routes/api.ts:744-745`). | Enters `else if (nextStatus === 'active')` guard (`line 753`) |
| 3 | Handler responds `res.status(400).json(...)` without updating SQLite (`lines 754-757`). | **Handled Safely** (HTTP 400 + UI alert banner) |

#### Conclusion
**Fix Verified** — Verified via `server/routes/api.test.ts` (test 3) and live Playwright UI test on `AIModelManagement`.

---

### 3. Bypassing Critical Safety Checks in Pre-Trial Checklist Submission

#### Summary
| Field | Value |
|---|---|
| Issue Type | Server-Side Safety Gate Bypass |
| Impact | High |
| Affected File | `server/routes/api.ts:899-928` |
| Test Scenario | `POST /api/checklists` with a failing critical safety item (`CAM_01: FAIL`) and `offlineShadowTrialApproved: true`, `productionAiApproved: true`. |

#### How It Was Fixed
The backend now computes authoritative readiness via `calculateChecklistSummary()` and rejects `offlineShadowTrialApproved` or `productionAiApproved` when safety prerequisites fail or items remain pending.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Payload arrives at `POST /api/checklists` (`server/routes/api.ts:871`). | Items validated against enum (`lines 892-897`) |
| 2 | `calculateChecklistSummary()` evaluates critical failures and pending counts (`lines 901-908`). | Returns `offlineShadowTrialReady: false` and `readinessStatus: 'NOT READY'` |
| 3 | Guards at `lines 910-921` abort before database insert with HTTP 400. | **Handled Safely** |

#### Conclusion
**Fix Verified** — Verified by API integration test (`server/routes/api.test.ts`, test 5).

---

### 4. Unauthorized Enabling of PLC Automatic Reject via Settings API

#### Summary
| Field | Value |
|---|---|
| Issue Type | Safety Control & Settings Tampering |
| Impact | High |
| Affected File | `server/routes/api.ts:52,1026-1068` |
| Test Scenario | `PUT /api/settings` with `{ "plc_integration_enabled": "true" }` or `{ "plc_mode": "AUTO_REJECT" }` or arbitrary key `{ "malicious_key": "123" }`. |

#### How It Was Fixed
Explicitly blocked `plc_integration_enabled !== 'false'` and `plc_mode` with HTTP 403, and enforced `ALLOWED_SETTINGS_KEYS` allowlist filtering (`python_ai_base_url`, `default_operator`, `plant_name`).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request arrives at `PUT /api/settings` (`server/routes/api.ts:1026`). | Input enters handler |
| 2 | Guard at `lines 1032-1040` detects PLC keys and responds HTTP 403 (`lines 1036-1039`). | PLC flags blocked |
| 3 | Non-allowlisted keys are filtered out at `lines 1042-1046`, returning HTTP 400 if none remain. | **Handled Safely** |

#### Conclusion
**Fix Verified** — Verified by API integration test (`server/routes/api.test.ts`, test 6).

---

### 5. CSV Formula Injection in Inspection History Export

#### Summary
| Field | Value |
|---|---|
| Issue Type | Spreadsheet Formula Injection |
| Impact | Medium |
| Affected File | `src/pages/InspectionHistoryPage.tsx:6,78-95` |
| Test Scenario | Exporting an inspection record whose `operatorName` or `notes` starts with `=CMD(...)`, `+1+1`, `-2+3`, or `@SUM(...)`. |

#### How It Was Fixed
Replaced raw template concatenation in `handleExportCsv()` with `escapeCsvCell()` from `src/utils/checklistLogic.ts`, prefixing dangerous leading characters with `'` and escaping double quotes.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | User clicks "ส่งออก CSV" on `InspectionHistoryPage` (`line 118`). | Invokes `handleExportCsv()` (`line 64`) |
| 2 | Every record field passes through `.map(escapeCsvCell)` (`lines 79-93`). | Leading `=`, `+`, `-`, `@`, `\t`, `\r` prefixed with `'` and quoted |
| 3 | Blob CSV generated with UTF-8 BOM and neutralized cell text (`lines 95-102`). | **Handled Safely** |

#### Conclusion
**Fix Verified** — Verified by unit test (`src/utils/checklistLogic.test.ts`, test 10) and API/module logic test (`server/routes/api.test.ts`, test 7).
