# PiraMobi Beta — Firestore Security Specification

## 1. Data Invariants
1. **Role & Moderation Integrity**: No user may create or update `/users/{uid}` with `role: "admin"`, modify their own `active` flag, or alter `moderationStatus`, `moderationReason`, `moderationStartsAt`, `moderationEndsAt`, `moderationUpdatedAt`, or `moderationUpdatedBy`.
2. **PII Isolation**: `/users/{uid}` (email, phone) is readable ONLY by the document owner (`request.auth.uid == uid`) or a verified administrator.
3. **Mandatory Driver Approval Gate**: Newly registered drivers in `/drivers/{uid}` MUST start with `approvalStatus: "pending_approval"`, `online: false`, and `available: false`. Drivers cannot modify `approvalStatus` to `"approved"`, `reviewedAt`, `reviewedBy`, `reviewedByName`, or `reviewNotes`. Unapproved or restricted drivers cannot go `online: true` or accept open rides.
4. **Exclusive Ride Acceptance**: A ride in `requested` or `searching_driver` can only transition to `accepted` by an approved, unrestricted driver if `existing().driverId == ""`, enforced via Firestore transaction + rules.
5. **Role-Separated Ride & Automated GPS Mutations**: Passengers cannot alter driver-only fields (`startedAt`, `completedAt`, `driverLocation`, `finalPrice`, `proximityNotifiedAt`, `arrivedNotifiedAt`). Drivers cannot change `passengerId`, `origin`, or `destination`.
6. **Terminal State Locking**: Once a ride reaches `completed`, `cancelled`, or `expired`, status cannot be reverted by non-admin users.
7. **Bidirectional Duplicate-Free Ratings**: Deterministic IDs (`rat_p_<rideId>` and `rat_d_<rideId>`) ensure at most one rating per direction per completed ride. Only participants of the completed ride may create a rating; raw ratings remain isolated to the ride participants and admin, while `/userRatings/{uid}` exposes only non-PII numeric average and count.
8. **Admin-Only Settings**: Tariff and GPS proximity/arrival configuration (`/settings/{id}`) is readable by authenticated users and writable strictly by verified admins.
9. **Temporary Ride Chat Isolation**: Messages under `/rides/{rideId}/messages/{messageId}` are restricted to the ride's assigned `passengerId` or `driverId` while active.
10. **24-Hour Ride History & Notification Retention**: Terminal rides and notifications retain 24h TTL cleanup behavior without affecting report/audit preservation.
11. **Reports & Immutable Audit Trail**: Reports (`/reports/{reportId}`) must come from an authenticated ride participant (`reporterId == request.auth.uid`) linked to an existing ride, cannot be anonymous, cannot be modified/deleted by non-admins, and never trigger automatic account bans without admin decision. `/adminAuditLogs/{logId}` is append-only by verified admins (`update: false, delete: false`).
12. **Independent Car & Moto Vehicles**: Drivers can store separate Car and Moto documents under `/vehicles/{vehicleId}` and track `carVehicleId`, `motoVehicleId`, and `activeVehicleType` on `/drivers/{driverId}`.
13. **Scheduled Trips 24-Hour Expiration & Cleanup Integrity**: Expired scheduled trips anchor `historyExpiresAt` and `ttlDeleteAt` to `departureTimestamp + 24h` (never shifting to `Date.now() + 24h`). Deletion of `/scheduledTrips`, `/scheduledTripBookings`, `/scheduledTripChats`, and `/scheduledTripMessages` is strictly gated to the trip owner driver (or verified admin) only when `request.time >= historyExpiresAt` (for terminal statuses) or `request.time >= departureAt + 24h` (for unstarted/expired trips, never `in_progress` or future trips).

## 2. Adversarial Scenarios Blocked (`PERMISSION_DENIED`)
1. Self-promotion to `role: "admin"` or `active: true` override on `/users/{uid}`.
2. Driver bypassing `"Cadastro em análise."` by patching `/drivers/{uid}` with `approvalStatus: "approved"` or setting `online: true` while `pending_approval`.
3. Suspended, temporarily blocked, or permanently banned passenger creating a new ride in `/rides/{rideId}` or driver accepting a ride / going online.
4. Double driver acceptance on an already-accepted ride.
5. Duplicate rating submission for the same ride (`rat_p_<rideId>` or `rat_d_<rideId>`) or rating by an uninvolved user or non-completed ride.
6. Self-approval or tampering with `/reports/{reportId}` status or deleting `/adminAuditLogs/{logId}`.
7. Unverified admin email or spoofed passenger/driver identity on chat, reports, or settings.
8. Non-admin deleting future, `in_progress`, or `< 24h` expired/cancelled `/scheduledTrips` or child `/scheduledTripBookings`, `/scheduledTripChats`, `/scheduledTripMessages`.
9. Passenger cancelling or hijacking another user's `/scheduledTripBookings` or mutating `driverId` / `passengerId` / seat math on `/scheduledTrips`.
