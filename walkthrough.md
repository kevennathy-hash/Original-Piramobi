# Security Summary

**Reviewed Files**: 14
**Issues Resolved**: 6

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Unauthenticated Push Relay | `server.ts` | 129 | `POST /api/push/send` forwarded Expo push tokens without verifying caller identity. | High | Fixed | Enforced `verifyFirebaseUserBearer` on every request so only signed-in users can relay push notifications. |
| Conditional Auth Bypass on OneSignal Push | `server.ts` / `worker/index.ts` / `functions/api/onesignal/send.ts` | 203 / 105 / 48 | Unauthenticated callers or forged `Authorization` omissions could dispatch broadcast or approval pushes when `Authorization` was omitted. | High | Fixed | Removed conditional bypasses and routed all requests through `evaluateOneSignalPushAuthPolicy`, enforcing `verifyFirebaseUserBearer` on ride pushes and `verifyFirebaseAdminBearer` on admin broadcasts, approvals, and moderation notices before reading config state. |
| Admin Verification Claim Check | `src/services/cloudMonitoringServer.ts` | 107 | Admin token verification checked the email address without asserting `emailVerified === true`. | Medium | Fixed | Updated `verifyFirebaseAdminBearer` to require `userCheck.emailVerified === true` alongside exact admin email match, matching Firestore rules. |
| Unvalidated External Image Scheme | `src/features/passenger/PassengerWorkspace.tsx` / `src/services/firestoreService.ts` | 1105 / 326 | `driverPhotoURL` was stored and rendered directly into `<img src>` without validating the URL protocol. | Medium | Fixed | Added `sanitizeSafeImageUrl` to allow only `https:` or `http:` image URLs, rejecting unsafe schemes such as `javascript:` or `data:` with an initials fallback. |
| Unnecessary Payment Key & Presence Exposure | `src/App.tsx` / `src/services/firestoreService.ts` | 1170 / 331 | Driver Pix key could remain attached on cash rides, and `activeDrivers/{uid}` was only flagged offline instead of deleted on sign-out/offline shift end. | Medium | Fixed | Gated `driverPixKey` strictly to `paymentMethod === 'pix'` via `shouldExposeDriverPixKeyOnRide` and deleted `activeDrivers/{uid}` via `clearActiveDriverPresence` / `setDriverOnlineStatus(uid, false)`. |
| PII Visibility & Stale Local Caches | `src/features/driver/DriverWorkspace.tsx` / `src/features/passenger/PassengerWorkspace.tsx` / `src/App.tsx` | 1624 / 1152 / 940 | Full passenger names appeared on unaccepted ride cards, full driver phone numbers rendered unmasked by default, and local caches persisted after logout. | Low | Fixed | Masked unaccepted passenger names (`formatDisplayFirstNameInitial`), masked driver phone numbers behind a `Mostrar`/`Ocultar` toggle (`maskPhoneBR`), and cleared sensitive caches (`clearSensitiveLocalCaches`, `clearRoutingInMemoryCaches`) on logout. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Firestore Access Control | `firestore.rules` | Enforces participant-only access on `rides`, `rideChat`, and `rideTracking`, field allowlists (`hasOnly`), and verified-email admin checks (`email_verified == true`). |
| Server Security Headers | `server.ts` | Applies `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy: geolocation=(self), microphone=(), camera=()` across responses. |
| CSV Formula Sanitization | `src/utils/driverFinance.ts` | Escapes spreadsheet control prefixes (`=`, `+`, `-`, `@`, tab, carriage return) in exported driver financial ledger CSV files. |
| Server-Only Secrets | `server.ts` / `worker/index.ts` | Keeps `ONESIGNAL_REST_API_KEY` and `GCP_SERVICE_ACCOUNT_JSON` strictly in server runtime environment variables and never exposes them to client bundles. |

---

## PoC Verification

### Unauthenticated & Non-Admin Push Dispatch Blocked
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing / Bypassable Authentication & Role Check |
| Impact | High |
| Affected File | `server.ts:203`, `worker/index.ts:105`, `functions/api/onesignal/send.ts:48` |
| Test Scenario | `POST /api/onesignal/send` with `{ "eventType": "broadcast", "targetAudience": "all", "title": "Teste", "body": "Mensagem" }` and no `Authorization` header (plus non-admin call evaluated via `evaluateOneSignalPushAuthPolicy`). |

#### How It Was Fixed
Every push dispatch request now evaluates `evaluateOneSignalPushAuthPolicy` and invokes either `verifyFirebaseAdminBearer` (for `driver_approved`, `moderation_notice`, `broadcast`, or wide role/all audiences) or `verifyFirebaseUserBearer` (for ride-scoped dispatches) unconditionally before checking service keys or contacting OneSignal/Expo.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unauthenticated `POST /api/onesignal/send` arrives at `server.ts:203` (`worker/index.ts:105` / `functions/api/onesignal/send.ts:48`) | Request enters handler |
| 2 | `evaluateOneSignalPushAuthPolicy` returns `{ requireUserAuth: true, requireAdminAuth: true }` for `broadcast` / `all` | Escalates to strict admin Bearer check |
| 3 | `verifyFirebaseAdminBearer(req.headers.authorization, ...)` invokes `verifyFirebaseUserBearer`, sees missing `Bearer` token at `src/services/cloudMonitoringServer.ts:79` | Returns HTTP `401` (`Token de autenticação ausente.`) — **Handled Safely** |

#### Conclusion
**Fix Verified** - Neither anonymous requests nor non-admin Firebase tokens can invoke broadcast, approval, moderation, or unauthenticated push relays.

### Unsafe Photo URL Scheme Rejected
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unvalidated Image URL Scheme |
| Impact | Medium |
| Affected File | `src/utils/securityPrivacy.ts:5`, `src/features/passenger/PassengerWorkspace.tsx:1105`, `src/services/firestoreService.ts:326` |
| Test Scenario | Driver profile or ride record containing `driverPhotoURL: "javascript:alert(1)"` or `"data:text/html,<script>..."`. |

#### How It Was Fixed
Added `sanitizeSafeImageUrl`, which parses candidate strings via `new URL(...)` and accepts only `https:` or `http:` origins, returning `""` for everything else.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Malicious URL enters `acceptRideAtomic` (`src/services/firestoreService.ts:326`) or `PassengerWorkspace.tsx:1105` | Passed to `sanitizeSafeImageUrl` |
| 2 | `parsed.protocol` is `'javascript:'`, failing the `https:` / `http:` check in `src/utils/securityPrivacy.ts:11` | Returns empty string `""` |
| 3 | `PassengerWorkspace` falls back to the driver initials avatar instead of rendering `<img>` | **Handled Safely** |

#### Conclusion
**Fix Verified** - Non-HTTP(S) image URLs are stripped before persistence and ignored by the UI avatar renderer.

### Cash Ride Pix Key Isolation & Offline Presence Removal
#### Summary
| Field | Value |
|---|---|
| Issue Type | Excessive Sensitive Data Exposure |
| Impact | Medium |
| Affected File | `src/App.tsx:940`, `src/App.tsx:1170`, `src/services/firestoreService.ts:227` |
| Test Scenario | Driver accepts a `cash` ride while having a Pix key configured, then goes offline or logs out. |

#### How It Was Fixed
`shouldExposeDriverPixKeyOnRide('cash')` evaluates to `false`, omitting `driverPixKey` from both sandbox and Firestore ride records on non-Pix rides. Going offline (`setDriverOnlineStatus(uid, false)`) or logging out (`handleLogout`) deletes `activeDrivers/{uid}`, stops Median background GPS, and wipes sensitive local caches.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Driver accepts a `cash` ride via `handleAcceptRide` (`src/App.tsx:1170` / `src/services/firestoreService.ts:331`) | `shouldExposeDriverPixKeyOnRide('cash')` returns `false` |
| 2 | `driverPixKey` is omitted (`undefined`) from the written ride payload | Passenger cash receipt contains no Pix key |
| 3 | Driver taps offline or logs out (`src/App.tsx:940`, `2115`) | Deletes `activeDrivers/{uid}`, stops background GPS, clears local cache — **Handled Safely** |

#### Conclusion
**Fix Verified** - Payment keys are shared strictly on Pix rides, and driver presence/local caches are removed upon going offline or signing out.
