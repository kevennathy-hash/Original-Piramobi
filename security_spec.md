# PiraMobi Beta — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Role Integrity**: No user may create or update their own `/users/{uid}` document with `role: "admin"`, nor modify their own `active` status.
2. **PII Isolation**: `/users/{uid}` (email, phone) is readable ONLY by the document owner (`request.auth.uid == uid`) or a verified administrator.
3. **Exclusive Ride Acceptance**: A ride in `requested` or `searching_driver` can only transition to `accepted` if `existing().driverId == ""` (unassigned) and `incoming().driverId == request.auth.uid`, enforced via Firestore transaction + rules.
4. **Role-Separated Ride Mutations**: Passengers cannot alter driver-only fields (`startedAt`, `completedAt`, `driverLocation`, `finalPrice`). Drivers cannot change `passengerId`, `origin`, or `destination`.
5. **Terminal State Locking**: Once a ride reaches `completed`, `cancelled`, or `expired`, status cannot be reverted by non-admin users.
6. **Temporal Integrity**: `createdAt` on create and `updatedAt` on driver/settings updates must equal `request.time` (server timestamp).
7. **Rating Consistency**: A rating can only be created by the passenger for an existing ride (`exists(/databases/$(database)/documents/rides/$(rideId))`) with score between 1 and 5.
8. **Admin-Only Settings**: Tariff configuration (`/settings/{id}`) is readable by authenticated users but writable strictly by verified admins.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Admin Escalation**: `POST /users/u1` with `{ role: "admin", active: true }` -> `PERMISSION_DENIED`.
2. **Role Mutation on Update**: `PATCH /users/u1` with `{ role: "admin" }` -> `PERMISSION_DENIED`.
3. **PII Cross-Read**: `GET /users/otherUid` by non-admin -> `PERMISSION_DENIED`.
4. **Shadow Field Injection**: `PATCH /users/u1` with `{ name: "Ana", isVerified: true }` -> `PERMISSION_DENIED`.
5. **ID Poisoning**: `PUT /rides/<200-char-invalid-id>` -> `PERMISSION_DENIED`.
6. **Spoofed Passenger Ride Creation**: `POST /rides/r1` where `passengerId != request.auth.uid` -> `PERMISSION_DENIED`.
7. **Double Driver Acceptance**: `PATCH /rides/r1` when `existing().status == "accepted"` by another driver -> `PERMISSION_DENIED`.
8. **State Shortcutting**: Driver tries to jump `requested` -> `completed` directly -> `PERMISSION_DENIED`.
9. **Terminal State Resurrection**: Non-admin tries to change `completed` ride back to `in_progress` -> `PERMISSION_DENIED`.
10. **Passenger Price Tampering**: Passenger tries to update `finalPrice: 0` on active ride -> `PERMISSION_DENIED`.
11. **Non-Admin Tariff Override**: Regular user tries `PATCH /settings/default` with `{ baseFare: 0 }` -> `PERMISSION_DENIED`.
12. **Unverified Email Spoofing**: Admin email claim with `email_verified: false` -> `PERMISSION_DENIED`.
