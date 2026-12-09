import firebaseConfig from '../../firebase-applet-config.json';
import { getGoogleCloudAccessToken } from './cloudMonitoringServer';
import { buildOneSignalNotificationPayload, buildOneSignalTargetClause, resolveCanonicalAppUrl } from './oneSignalTargeting';
import { formatScheduledDateBR } from '../utils/scheduledTrips';

export interface ScheduledAutomationEnv {
  GCP_SERVICE_ACCOUNT_JSON?: string;
  ONESIGNAL_APP_ID?: string;
  ONESIGNAL_REST_API_KEY?: string;
  APP_URL?: string;
}

export interface ScheduledReconcileResult {
  ok: boolean;
  configured: boolean;
  checkedCount: number;
  transitionedTripIds: string[];
  notifiedUsersCount: number;
  skippedReason?: string;
  errors?: string[];
}

interface FirestoreRestValue {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
  nullValue?: null;
}

interface FirestoreRestDocument {
  name: string;
  fields?: Record<string, FirestoreRestValue>;
  updateTime?: string;
}

function readString(fields: Record<string, FirestoreRestValue> | undefined, key: string): string {
  return fields?.[key]?.stringValue ?? '';
}

function readNumber(fields: Record<string, FirestoreRestValue> | undefined, key: string): number {
  const val = fields?.[key];
  if (!val) return 0;
  if (typeof val.doubleValue === 'number') return val.doubleValue;
  if (typeof val.integerValue === 'string') return Number(val.integerValue) || 0;
  return 0;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toOneSignalUuid(input: string): string {
  const clean = input.trim();
  if (UUID_REGEX.test(clean)) return clean.toLowerCase();
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let h3 = 0x243f6a88;
  let h4 = 0xb7e15162;
  for (let i = 0; i < clean.length; i++) {
    const c = clean.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ (c + i), 0x01000193);
    h3 = Math.imul(h3 ^ (c * 31 + i), 0x01000193);
    h4 = Math.imul(h4 ^ (c * 131 + i), 0x01000193);
  }
  const hex = (n: number) => (n >>> 0).toString(16).padStart(8, '0');
  const raw = `${hex(h1)}${hex(h2)}${hex(h3)}${hex(h4)}`;
  const variantNibble = ((parseInt(raw[16], 16) & 0x3) | 0x8).toString(16);
  return `${raw.slice(0, 8)}-${raw.slice(8, 12)}-4${raw.slice(13, 16)}-${variantNibble}${raw.slice(17, 20)}-${raw.slice(20, 32)}`;
}

async function createFirestoreNotificationIfAbsent(params: {
  baseDocsUrl: string;
  accessToken: string;
  docId: string;
  userId: string;
  title: string;
  body: string;
  tripId: string;
  nowIso: string;
}): Promise<boolean> {
  const expiresIso = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const res = await fetch(
    `${params.baseDocsUrl}/notifications?documentId=${encodeURIComponent(params.docId)}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fields: {
          id: { stringValue: params.docId },
          userId: { stringValue: params.userId },
          title: { stringValue: params.title },
          body: { stringValue: params.body },
          type: { stringValue: 'scheduled_trip_started' },
          scheduledTripId: { stringValue: params.tripId },
          read: { booleanValue: false },
          createdAt: { timestampValue: params.nowIso },
          expiresAt: { timestampValue: expiresIso },
        },
      }),
    }
  );
  // 200 OK = created; 409 ALREADY_EXISTS = idempotent duplicate skip
  return res.ok;
}

async function dispatchServerOneSignal(params: {
  env: ScheduledAutomationEnv;
  externalUserIds: string[];
  targetRole: 'passenger' | 'driver';
  title: string;
  body: string;
  tripId: string;
  idempotencyKey: string;
}): Promise<void> {
  const appId = (params.env.ONESIGNAL_APP_ID || '').trim();
  const restApiKey = (params.env.ONESIGNAL_REST_API_KEY || '').trim();
  if (!appId || !restApiKey || appId === 'SEU_ONESIGNAL_APP_ID') return;

  const targetClause = buildOneSignalTargetClause({
    externalUserIds: params.externalUserIds,
    targetRole: params.targetRole,
  });
  if (!targetClause) return;

  const payload = buildOneSignalNotificationPayload({
    appId,
    title: params.title.slice(0, 120),
    body: params.body.slice(0, 400),
    targetClause,
    canonicalAppUrl: resolveCanonicalAppUrl(params.env.APP_URL, undefined),
    eventType: 'scheduled_trip_started',
    tripId: params.tripId,
    screen: 'scheduled_trips',
    userRole: params.targetRole,
    idempotencyUuid: toOneSignalUuid(params.idempotencyKey),
    ttlSeconds: 300,
  });

  await fetch('https://api.onesignal.com/notifications', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      Authorization: `Key ${restApiKey}`,
    },
    body: JSON.stringify(payload),
  }).catch(() => {});
}

/**
 * Reconciles all due scheduledTrips whose departureTimestamp <= nowMs (America/Fortaleza)
 * directly in Firestore REST API — works even when driver and passenger apps are closed.
 * Never transitions completed, cancelled, or expired trips, and never modifies seat allocations.
 */
export async function runScheduledTripReconciliation(
  env: ScheduledAutomationEnv,
  nowMs = Date.now()
): Promise<ScheduledReconcileResult> {
  const saRaw = (env.GCP_SERVICE_ACCOUNT_JSON || '').trim();
  if (!saRaw) {
    return {
      ok: true,
      configured: false,
      checkedCount: 0,
      transitionedTripIds: [],
      notifiedUsersCount: 0,
      skippedReason: 'GCP_SERVICE_ACCOUNT_JSON_NOT_SET',
    };
  }

  let sa: { client_email?: string; private_key?: string; project_id?: string };
  try {
    sa = JSON.parse(saRaw) as typeof sa;
  } catch {
    return {
      ok: false,
      configured: true,
      checkedCount: 0,
      transitionedTripIds: [],
      notifiedUsersCount: 0,
      skippedReason: 'INVALID_SERVICE_ACCOUNT_JSON',
    };
  }

  const projectId = firebaseConfig.projectId || sa.project_id || '';
  const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';
  if (!projectId) {
    return {
      ok: false,
      configured: true,
      checkedCount: 0,
      transitionedTripIds: [],
      notifiedUsersCount: 0,
      skippedReason: 'MISSING_PROJECT_ID',
    };
  }

  const baseDocsUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents`;
  const accessToken = await getGoogleCloudAccessToken(
    sa,
    'https://www.googleapis.com/auth/datastore'
  );

  const queryRes = await fetch(`${baseDocsUrl}:runQuery`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'scheduledTrips' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'status' },
            op: 'IN',
            value: {
              arrayValue: {
                values: [
                  { stringValue: 'available' },
                  { stringValue: 'partially_reserved' },
                  { stringValue: 'full' },
                  { stringValue: 'reservations_closed' },
                ],
              },
            },
          },
        },
        limit: 100,
      },
    }),
  });

  if (!queryRes.ok) {
    const errText = await queryRes.text().catch(() => '');
    return {
      ok: false,
      configured: true,
      checkedCount: 0,
      transitionedTripIds: [],
      notifiedUsersCount: 0,
      errors: [errText || `HTTP ${queryRes.status}`],
    };
  }

  const rows = (await queryRes.json()) as Array<{ document?: FirestoreRestDocument }>;
  const docs = rows.map((r) => r.document).filter((d): d is FirestoreRestDocument => Boolean(d));
  const nowIso = new Date(nowMs).toISOString();
  const transitionedTripIds: string[] = [];
  let notifiedUsersCount = 0;
  const errors: string[] = [];

  for (const docItem of docs) {
    const fields = docItem.fields;
    const departureTs = readNumber(fields, 'departureTimestamp');
    if (!Number.isFinite(departureTs) || departureTs <= 0 || nowMs < departureTs) {
      continue;
    }

    const tripId = readString(fields, 'id') || docItem.name.split('/').pop() || '';
    const driverId = readString(fields, 'driverId');
    const originCity = readString(fields, 'originCity');
    const destinationCity = readString(fields, 'destinationCity');
    const departureDate = readString(fields, 'departureDate');
    const departureTime = readString(fields, 'departureTime');
    const existingPushSentAt = fields?.autoStartPushSentAt?.timestampValue || fields?.autoStartPushSentAt?.stringValue;

    if (!tripId || !docItem.updateTime) continue;

    // Optimistic PATCH guarded by currentDocument.updateTime so concurrent crons never double-fire
    const patchUrl =
      `${baseDocsUrl}/scheduledTrips/${encodeURIComponent(tripId)}` +
      `?updateMask.fieldPaths=status` +
      `&updateMask.fieldPaths=reservationsClosed` +
      `&updateMask.fieldPaths=bookingsClosedAt` +
      `&updateMask.fieldPaths=autoStartedAt` +
      `&updateMask.fieldPaths=startedAt` +
      `&updateMask.fieldPaths=ttlDeleteAt` +
      `&updateMask.fieldPaths=updatedAt` +
      `&currentDocument.updateTime=${encodeURIComponent(docItem.updateTime)}`;

    const patchRes = await fetch(patchUrl, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fields: {
          status: { stringValue: 'in_progress' },
          reservationsClosed: { booleanValue: true },
          bookingsClosedAt: { timestampValue: nowIso },
          autoStartedAt: { timestampValue: nowIso },
          startedAt: { timestampValue: nowIso },
          ttlDeleteAt: { nullValue: null },
          updatedAt: { timestampValue: nowIso },
        },
      }),
    });

    if (!patchRes.ok) {
      if (patchRes.status !== 400 && patchRes.status !== 409) {
        errors.push(`Trip ${tripId}: HTTP ${patchRes.status}`);
      }
      continue;
    }

    transitionedTripIds.push(tripId);

    if (existingPushSentAt) {
      continue;
    }

    // Fetch confirmed bookings for this trip to notify driver + passengers idempotently
    const bookingsRes = await fetch(`${baseDocsUrl}:runQuery`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: 'scheduledTripBookings' }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'tripId' },
              op: 'EQUAL',
              value: { stringValue: tripId },
            },
          },
          limit: 100,
        },
      }),
    });

    const passengerIds = new Set<string>();
    if (bookingsRes.ok) {
      const bRows = (await bookingsRes.json()) as Array<{ document?: FirestoreRestDocument }>;
      for (const bRow of bRows) {
        const bFields = bRow.document?.fields;
        if (!bFields) continue;
        if (readString(bFields, 'status') === 'confirmed') {
          const pId = readString(bFields, 'passengerId');
          if (pId) passengerIds.add(pId);
        }
      }
    }

    const formattedDate = departureDate ? formatScheduledDateBR(departureDate) : '';
    if (driverId) {
      const driverNotifCreated = await createFirestoreNotificationIfAbsent({
        baseDocsUrl,
        accessToken,
        docId: `ntf_autostart_${tripId}_${driverId}`,
        userId: driverId,
        title: 'Viagem iniciada automaticamente',
        body: `As reservas para ${originCity} -> ${destinationCity} (${formattedDate} às ${departureTime}) foram encerradas e a viagem entrou EM ANDAMENTO.`,
        tripId,
        nowIso,
      });
      if (driverNotifCreated) {
        notifiedUsersCount += 1;
        await dispatchServerOneSignal({
          env,
          externalUserIds: [driverId],
          targetRole: 'driver',
          title: 'Viagem em andamento',
          body: `${originCity} -> ${destinationCity} atingiu o horário de saída. Acesse a lista de embarque e finalize após concluir o percurso.`,
          tripId,
          idempotencyKey: `sch_autostart_${tripId}_${driverId}`,
        });
      }
    }

    for (const passengerId of passengerIds) {
      const paxCreated = await createFirestoreNotificationIfAbsent({
        baseDocsUrl,
        accessToken,
        docId: `ntf_autostart_${tripId}_${passengerId}`,
        userId: passengerId,
        title: 'Sua viagem agendada entrou em andamento',
        body: `A viagem ${originCity} -> ${destinationCity} (${formattedDate} às ${departureTime}) atingiu o horário de partida. Sua passagem segue válida para embarque.`,
        tripId,
        nowIso,
      });
      if (paxCreated) {
        notifiedUsersCount += 1;
        await dispatchServerOneSignal({
          env,
          externalUserIds: [passengerId],
          targetRole: 'passenger',
          title: 'Viagem no horário de partida',
          body: `${originCity} -> ${destinationCity} entrou em andamento. Apresente sua passagem digital no embarque.`,
          tripId,
          idempotencyKey: `sch_autostart_${tripId}_${passengerId}`,
        });
      }
    }

    await fetch(
      `${baseDocsUrl}/scheduledTrips/${encodeURIComponent(tripId)}?updateMask.fieldPaths=autoStartPushSentAt`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          fields: {
            autoStartPushSentAt: { timestampValue: nowIso },
          },
        }),
      }
    ).catch(() => {});
  }

  return {
    ok: errors.length === 0,
    configured: true,
    checkedCount: docs.length,
    transitionedTripIds,
    notifiedUsersCount,
    ...(errors.length > 0 ? { errors } : {}),
  };
}
