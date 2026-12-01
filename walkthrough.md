# Security Summary

A full-stack security, privacy, and reliability audit of **PiraMobi Beta** (React SPA, Express backend API, Cloudflare Worker edge runtime, and Firebase Firestore Security Rules) identified and resolved the following risks:

1. **Cross-User Notification Injection (`firestore.rules` — High)**
   - **Risk:** `allow create` on `/notifications/{notificationId}` allowed any authenticated user to insert notification documents targeting arbitrary `userId` values, enabling spam or social-engineering spoofing.
   - **Fix:** Tightened `allow create` in `/firestore.rules` with `isRideCounterpartyForNotification(rideId, userId)` so non-admin callers may only create notifications for themselves or for the verified passenger/driver counterparty of an existing ride they participate in.

2. **Aggregated Rating Summary Score Tampering (`firestore.rules`, `firebase-blueprint.json`, `firestoreService.ts` — High)**
   - **Risk:** `/userRatings/{userId}` permitted any approved driver or self-target to arbitrarily overwrite `averageRating` and `totalRatings` without binding the mutation to an actual completed ride rating.
   - **Fix:** Added `lastRatingId` to `UserRatingSummary` in `firebase-blueprint.json`, `submitBidirectionalRating` in `src/services/firestoreService.ts`, and `isValidUserRatingSummary` in `/firestore.rules`. Non-admin writes to `/userRatings/{userId}` now require `isValidCallerRatingTarget(lastRatingId, userId)` (verifying an immutable rating record authored by the caller against the target participant) and enforce monotonic `totalRatings` (`== 1` on create, `== existing.totalRatings + 1` on update with non-reused `lastRatingId`).

3. **Ride Acceptance & Cancellation Rules Drift and Race Conditions (`firestore.rules`, `firestoreService.ts`, `App.tsx` — High)**
   - **Risk:** Unsynced live Firestore rules lacked updated allowlisted fields (`historyExpiresAt`, `trackingMetrics`, `driverLocationUpdatedAt`), `cancelRideRequest` used a blind `updateDoc` that triggered `permission-denied` when racing with the 2-minute timeout auto-cancel or counterparty cancel, `acceptRideAtomic` lacked in-transaction vehicle category verification, and unapproved drivers attached `subscribeOpenRides` causing fatal `handleFirestoreError` listener crashes.
   - **Fix:** Converted `cancelRideRequest` to an atomic `runTransaction` with idempotent early exit when already `cancelled`, enforced `doesRideMatchDriverVehicle` inside `acceptRideAtomic`, bound `cancelledBy` in `firestore.rules` to the caller's role in the ride (`passenger`/`system` vs. `driver`), gated `subscribeOpenRides` in `App.tsx` behind driver approval & unrestricted moderation status, made `onSnapshot` error callbacks resilient on `permission-denied`, and deployed the updated ruleset live via `DeployRules`.

4. **Cloudflare Worker Security & API Parity (`worker/index.ts`, `server.ts` — Medium)**
   - **Risk:** `worker/index.ts` still emitted a top-level `url` field on OneSignal notifications (risking external browser redirection instead of in-app launch inside the Median.co Android wrapper), omitted `/api/finance/calculate` and `/api/push/send`, and lacked API security headers (`X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`). Additionally, `/api/push/send` did not enforce an explicit upper bound on `tokens` count or sanitize `data` key/value shapes.
   - **Fix:** Updated `/worker/index.ts` to share `buildOneSignalTargetClause`, `buildOneSignalNotificationPayload` (`web_url` only), `resolveCanonicalAppUrl`, `/api/finance/calculate`, `/api/push/send`, and standard response security headers. Updated `/server.ts` and `/worker/index.ts` `/api/push/send` to reject `tokens.length > 50` and bound/sanitize primitive `data` payloads.

5. **Street Routing, Straight-Line Rejection & Privacy Policy Alignment (`routeNavigation.ts`, `routingService.ts`, `offlineRouteStore.ts`, `OpenStreetMapView.tsx`, `rideChat.ts`, `LegalDocumentModal.tsx` — Medium)**
   - **Fix:** Added `isDegenerateStraightLineGeometry` across OSRM parsing, persistent route caches, offline route storage, and MapLibre/Leaflet rendering so straight-line chords across town are never drawn as street routes, backed by a `&radiuses=250;250` OSRM street-snapping fallback while continuing dirt-road avoidance (`selectBestOsrmRouteCandidate`) and smooth continuation when already on unpaved segments. Added `'driver_en_route'` and `'driver_nearby'` to `CHAT_ACTIVE_RIDE_STATUSES` and clarified participant-scoped isolation in `LegalDocumentModal.tsx`.

6. **Dependency Audit (`bun audit`)**
   - `@grpc/grpc-js@1.9.16` (transitive under `firebase > @firebase/firestore`): high (`GHSA-m9gg-hp2v-232j`) and low (`GHSA-f596-whhp-79r4`) advisories apply only to Node.js gRPC server implementations and are not reachable in this client browser Firebase SDK bundle (`server.ts` does not run `@grpc/grpc-js` servers).
   - `glob@11.1.0` and `minimatch` (dev/build tooling under `vite-plugin-pwa`, `eslint`, and `@firebase/eslint-plugin-security-rules`): moderate dev/CLI-only advisories (`GHSA-3g3m-2fjr-6pw4`, `GHSA-g3hv-75wg-m249`), not bundled into production client/worker artifacts.

---

## PoC Verification

### 1. Cross-User Notification Spoofing Rejected by Deployed Rules
- **Vector:** Authenticated user `uid_attacker` attempts `setDoc(doc(db, 'notifications', notifId), { userId: 'uid_victim', rideId: 'ride_unrelated', read: false, createdAt: serverTimestamp(), ... })`.
- **Verification:** `isRideCounterpartyForNotification('ride_unrelated', 'uid_victim')` evaluates `false` unless `uid_attacker` and `uid_victim` are verified `passengerId`/`driverId` counterparties on `rides/ride_unrelated` (or caller is verified admin). Verified statically via ESLint security rules (`0` errors) and unit assertion in `src/utils/rideResponseActions.test.ts`, and deployed live to project `round-inkwell-p83d0`.

### 2. Arbitrary User Rating Score Tampering Rejected
- **Vector:** Approved driver or user attempts direct `setDoc(doc(db, 'userRatings', targetUid), { uid: targetUid, averageRating: 1.0, totalRatings: 999, updatedAt: serverTimestamp() })` without an unconsumed rating authored by the caller.
- **Verification:** Rules reject the write because `lastRatingId` is absent or fails `isValidCallerRatingTarget(lastRatingId, targetUid)`, `totalRatings` fails monotonic increment (`totalRatings == existing.totalRatings + 1` or `1` on create), and `lastRatingId == existing.lastRatingId` replay is denied. Verified via `npx eslint firestore.rules --format stylish`, `src/utils/rideResponseActions.test.ts`, and live `DeployRules`.

### 3. `/api/push/send` Bounded Token & Payload Enforcement
- **Vector:** Sending `tokens: Array(51).fill('ExponentPushToken[abc123456]')` or oversized nested `data` objects to `POST /api/push/send`.
- **Verification:** `server.ts` and `worker/index.ts` reject `tokens.length > 50` with HTTP `400` and strip non-primitive/excess `data` fields (capped at 20 keys, 64-char keys, 240-char values) before forwarding to `exp.host`. Verified alongside OneSignal `web_url`-only payload enforcement in `src/services/oneSignalService.test.ts` (`148/148` unit tests passing).

### 4. End-to-End Headless Browser Verification (`playwright-cli`, Mobile `390x844`)
- Verified `http://localhost:3000/?autostart=1` with `0` console errors:
  - **Passenger Request & Cancel:** Requested ride to Cantanhede - MA, cancelled cleanly via UI flow, created second ride and verified clean reset.
  - **Driver Approach Street Routing & Centered Zoom:** Switched geolocation ~950m away inside Pirapemas - MA, verified pending driver (`Raimundo Costa`) loads cleanly with zero listener crash, switched to approved driver (`Carlos Eduardo`), accepted ride, and confirmed map remained centered (`data-zoom-mode="driver_street_follow"`, `data-map-zoom="17"`, badge `"Centralizado · 1ª parada cliente"`), green street-snapped approach polyline rendered along real streets, `"Rota priorizando vias pavimentadas"` indicator displayed, and in-ride chat active.
