import firebaseConfig from '../../firebase-applet-config.json';
import { ADMIN_EMAIL } from '../constants';
import type {
  FirebaseMonitoringResponse,
  MonitoringPeriod,
  MonitoringSeriesPoint,
} from '../types';

export interface ServerMonitoringEnv {
  GCP_SERVICE_ACCOUNT_JSON?: string;
  GCP_MONITORING_PROJECT_ID?: string;
  FIREBASE_WEB_API_KEY?: string;
}

interface ServiceAccountJson {
  client_email?: string;
  private_key?: string;
  project_id?: string;
}

interface CloudTimeSeriesResponse {
  timeSeries?: Array<{
    points?: Array<{
      interval?: { endTime?: string; startTime?: string };
      value?: { int64Value?: string; doubleValue?: number };
    }>;
  }>;
}

const PERIOD_CONFIG: Record<
  MonitoringPeriod,
  { hours: number; alignmentSeconds: number; bucketMode: 'hour' | 'day' }
> = {
  '24h': { hours: 24, alignmentSeconds: 3600, bucketMode: 'hour' },
  '7d': { hours: 24 * 7, alignmentSeconds: 86400, bucketMode: 'day' },
  '30d': { hours: 24 * 30, alignmentSeconds: 86400, bucketMode: 'day' },
  '90d': { hours: 24 * 90, alignmentSeconds: 86400, bucketMode: 'day' },
};

// Reference Spark (free tier) daily quotas documented by Google Cloud Firestore
const SPARK_DAILY_READ_LIMIT = 50000;
const SPARK_DAILY_WRITE_LIMIT = 20000;
const SPARK_DAILY_DELETE_LIMIT = 20000;
const SPARK_STORAGE_LIMIT_BYTES = 1024 * 1024 * 1024; // 1 GiB

function toBase64Url(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function pemToDerBytes(pem: string): Uint8Array {
  const cleaned = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function verifyFirebaseUserBearer(
  authHeader: string | null | undefined,
  webApiKey?: string
): Promise<{
  ok: boolean;
  uid?: string;
  email?: string;
  emailVerified?: boolean;
  error?: string;
  status: number;
}> {
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return { ok: false, error: 'Token de autenticação ausente.', status: 401 };
  }

  const key = (webApiKey || firebaseConfig.apiKey || '').trim();
  if (!key) {
    return { ok: false, error: 'Chave pública do Firebase Auth não configurada.', status: 500 };
  }

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(key)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: token }),
      }
    );
    if (!res.ok) {
      return { ok: false, error: 'Sessão Firebase inválida ou expirada.', status: 401 };
    }
    const data = (await res.json()) as {
      users?: Array<{ email?: string; emailVerified?: boolean; localId?: string }>;
    };
    const user = data.users?.[0];
    if (!user?.localId) {
      return { ok: false, error: 'Usuário não identificado no token.', status: 401 };
    }
    return {
      ok: true,
      uid: user.localId,
      email: user.email,
      emailVerified: Boolean(user.emailVerified),
      status: 200,
    };
  } catch {
    return { ok: false, error: 'Falha ao validar credenciais do usuário.', status: 502 };
  }
}

export async function verifyFirebaseAdminBearer(
  authHeader: string | null | undefined,
  webApiKey?: string
): Promise<{ ok: boolean; email?: string; error?: string; status: number }> {
  const userCheck = await verifyFirebaseUserBearer(authHeader, webApiKey);
  if (!userCheck.ok) {
    return { ok: false, error: userCheck.error, status: userCheck.status };
  }
  if (
    !userCheck.email ||
    !userCheck.emailVerified ||
    userCheck.email.toLowerCase() !== ADMIN_EMAIL.toLowerCase()
  ) {
    return { ok: false, error: 'Acesso restrito ao administrador autorizado.', status: 403 };
  }
  return { ok: true, email: userCheck.email, status: 200 };
}

export async function getGoogleCloudAccessToken(
  sa: ServiceAccountJson,
  scope = 'https://www.googleapis.com/auth/monitoring.read'
): Promise<string> {
  if (!sa.client_email || !sa.private_key) {
    throw new Error('JSON da conta de serviço sem client_email ou private_key.');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const header = toBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = toBase64Url(
    JSON.stringify({
      iss: sa.client_email,
      scope,
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );
  const unsigned = `${header}.${claim}`;
  const keyBytes = pemToDerBytes(sa.private_key);
  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    keyBytes.buffer as ArrayBuffer,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    new TextEncoder().encode(unsigned)
  );
  const jwt = `${unsigned}.${toBase64Url(new Uint8Array(signature))}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });
  const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
    access_token?: string;
    error_description?: string;
  };
  if (!tokenRes.ok || !tokenJson.access_token) {
    throw new Error(tokenJson.error_description || 'Não foi possível obter token OAuth no Google Cloud.');
  }
  return tokenJson.access_token;
}

async function queryMonitoringMetric(params: {
  projectId: string;
  accessToken: string;
  metricType: string;
  startIso: string;
  endIso: string;
  alignmentSeconds: number;
  aligner: 'ALIGN_SUM' | 'ALIGN_MEAN';
}): Promise<{
  available: boolean;
  total: number | null;
  latest: number | null;
  byTimestamp: Map<string, number>;
  reason?: string;
}> {
  const url = new URL(
    `https://monitoring.googleapis.com/v3/projects/${encodeURIComponent(params.projectId)}/timeSeries`
  );
  url.searchParams.set('filter', `metric.type = "${params.metricType}"`);
  url.searchParams.set('interval.startTime', params.startIso);
  url.searchParams.set('interval.endTime', params.endIso);
  url.searchParams.set('aggregation.alignmentPeriod', `${params.alignmentSeconds}s`);
  url.searchParams.set('aggregation.perSeriesAligner', params.aligner);
  url.searchParams.set('aggregation.crossSeriesReducer', 'REDUCE_SUM');
  url.searchParams.set('view', 'FULL');

  try {
    const res = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${params.accessToken}` },
    });
    if (!res.ok) {
      return {
        available: false,
        total: null,
        latest: null,
        byTimestamp: new Map(),
        reason: `Google Cloud Monitoring retornou HTTP ${res.status}.`,
      };
    }
    const json = (await res.json()) as CloudTimeSeriesResponse;
    const byTimestamp = new Map<string, number>();
    let total = 0;
    let latest: number | null = null;
    let latestMs = -1;
    let pointCount = 0;

    for (const series of json.timeSeries || []) {
      for (const point of series.points || []) {
        const rawVal =
          point.value?.int64Value !== undefined
            ? Number(point.value.int64Value)
            : typeof point.value?.doubleValue === 'number'
              ? point.value.doubleValue
              : null;
        const ts = point.interval?.endTime || point.interval?.startTime;
        if (rawVal === null || !Number.isFinite(rawVal) || !ts) continue;
        pointCount += 1;
        total += rawVal;
        const bucketKey = ts.slice(0, params.alignmentSeconds <= 3600 ? 13 : 10);
        byTimestamp.set(bucketKey, (byTimestamp.get(bucketKey) || 0) + rawVal);
        const ms = new Date(ts).getTime();
        if (ms > latestMs) {
          latestMs = ms;
          latest = rawVal;
        }
      }
    }

    if (pointCount === 0) {
      return {
        available: false,
        total: null,
        latest: null,
        byTimestamp,
        reason: 'Sem pontos publicados pelo Cloud Monitoring para este período.',
      };
    }

    return { available: true, total: Math.round(total), latest, byTimestamp };
  } catch (err) {
    return {
      available: false,
      total: null,
      latest: null,
      byTimestamp: new Map(),
      reason: err instanceof Error ? err.message : 'Erro ao consultar Cloud Monitoring.',
    };
  }
}

function formatBucketLabel(isoPrefix: string, bucketMode: 'hour' | 'day'): string {
  if (bucketMode === 'hour') {
    const hour = isoPrefix.slice(11, 13);
    return `${hour}h`;
  }
  const [, month, day] = isoPrefix.split('-');
  return day && month ? `${day}/${month}` : isoPrefix;
}

function calcUtilization(
  total: number | null,
  dailyLimit: number | null,
  hours: number
): number | null {
  if (total === null || dailyLimit === null || dailyLimit <= 0) return null;
  const periodDays = Math.max(1, hours / 24);
  const periodQuota = dailyLimit * periodDays;
  return Number(Math.min(999, (total / periodQuota) * 100).toFixed(1));
}

export async function buildFirebaseMonitoringReport(params: {
  periodParam?: string | null;
  env: ServerMonitoringEnv;
}): Promise<FirebaseMonitoringResponse> {
  const period: MonitoringPeriod =
    params.periodParam === '7d' ||
    params.periodParam === '30d' ||
    params.periodParam === '90d'
      ? params.periodParam
      : '24h';

  const cfg = PERIOD_CONFIG[period];
  const projectId = (params.env.GCP_MONITORING_PROJECT_ID || firebaseConfig.projectId || '').trim();
  const saRaw = (params.env.GCP_SERVICE_ACCOUNT_JSON || '').trim();
  const fetchedAt = new Date().toISOString();

  if (!saRaw) {
    return {
      ok: true,
      period,
      fetchedAt,
      projectId,
      cloudMonitoringConfigured: false,
      cloudMonitoringError:
        'Credencial GCP_SERVICE_ACCOUNT_JSON não configurada no servidor. Métricas oficiais de leituras, gravações, exclusões e armazenamento do Cloud Monitoring permanecem indisponíveis até a configuração.',
      reads: { available: false, value: null, unit: 'ops', reason: 'Métrica indisponível' },
      writes: { available: false, value: null, unit: 'ops', reason: 'Métrica indisponível' },
      deletes: { available: false, value: null, unit: 'ops', reason: 'Métrica indisponível' },
      storageBytes: { available: false, value: null, unit: 'bytes', reason: 'Métrica indisponível' },
      timeSeries: [],
      quotas: {
        planLabel: 'Referência Spark / Free Tier Firestore',
        dailyReadLimit: SPARK_DAILY_READ_LIMIT,
        dailyWriteLimit: SPARK_DAILY_WRITE_LIMIT,
        dailyDeleteLimit: SPARK_DAILY_DELETE_LIMIT,
        storageLimitBytes: SPARK_STORAGE_LIMIT_BYTES,
        readUtilizationPercent: null,
        writeUtilizationPercent: null,
        deleteUtilizationPercent: null,
        storageUtilizationPercent: null,
      },
    };
  }

  let sa: ServiceAccountJson;
  try {
    sa = JSON.parse(saRaw) as ServiceAccountJson;
  } catch {
    return {
      ok: true,
      period,
      fetchedAt,
      projectId,
      cloudMonitoringConfigured: false,
      cloudMonitoringError: 'GCP_SERVICE_ACCOUNT_JSON inválido no ambiente do servidor.',
      reads: { available: false, value: null, reason: 'JSON inválido' },
      writes: { available: false, value: null, reason: 'JSON inválido' },
      deletes: { available: false, value: null, reason: 'JSON inválido' },
      storageBytes: { available: false, value: null, reason: 'JSON inválido' },
      timeSeries: [],
      quotas: {
        planLabel: 'Referência Spark / Free Tier Firestore',
        dailyReadLimit: SPARK_DAILY_READ_LIMIT,
        dailyWriteLimit: SPARK_DAILY_WRITE_LIMIT,
        dailyDeleteLimit: SPARK_DAILY_DELETE_LIMIT,
        storageLimitBytes: SPARK_STORAGE_LIMIT_BYTES,
        readUtilizationPercent: null,
        writeUtilizationPercent: null,
        deleteUtilizationPercent: null,
        storageUtilizationPercent: null,
      },
    };
  }

  const effectiveProject = (sa.project_id || projectId).trim();
  const endMs = Date.now();
  const startMs = endMs - cfg.hours * 3600 * 1000;
  const startIso = new Date(startMs).toISOString();
  const endIso = new Date(endMs).toISOString();

  try {
    const accessToken = await getGoogleCloudAccessToken(sa);
    const [readsRes, writesRes, deletesRes, storageRes] = await Promise.all([
      queryMonitoringMetric({
        projectId: effectiveProject,
        accessToken,
        metricType: 'firestore.googleapis.com/document/read_count',
        startIso,
        endIso,
        alignmentSeconds: cfg.alignmentSeconds,
        aligner: 'ALIGN_SUM',
      }),
      queryMonitoringMetric({
        projectId: effectiveProject,
        accessToken,
        metricType: 'firestore.googleapis.com/document/write_count',
        startIso,
        endIso,
        alignmentSeconds: cfg.alignmentSeconds,
        aligner: 'ALIGN_SUM',
      }),
      queryMonitoringMetric({
        projectId: effectiveProject,
        accessToken,
        metricType: 'firestore.googleapis.com/document/delete_count',
        startIso,
        endIso,
        alignmentSeconds: cfg.alignmentSeconds,
        aligner: 'ALIGN_SUM',
      }),
      queryMonitoringMetric({
        projectId: effectiveProject,
        accessToken,
        metricType: 'datastore.googleapis.com/entity/bytes',
        startIso,
        endIso,
        alignmentSeconds: cfg.alignmentSeconds,
        aligner: 'ALIGN_MEAN',
      }),
    ]);

    const allKeys = Array.from(
      new Set([
        ...readsRes.byTimestamp.keys(),
        ...writesRes.byTimestamp.keys(),
        ...deletesRes.byTimestamp.keys(),
      ])
    ).sort();

    const timeSeries: MonitoringSeriesPoint[] = allKeys.map((key) => ({
      timestamp: key,
      label: formatBucketLabel(key, cfg.bucketMode),
      reads: readsRes.available ? (readsRes.byTimestamp.get(key) ?? 0) : null,
      writes: writesRes.available ? (writesRes.byTimestamp.get(key) ?? 0) : null,
      deletes: deletesRes.available ? (deletesRes.byTimestamp.get(key) ?? 0) : null,
    }));

    const storageVal = storageRes.available && storageRes.latest !== null ? Math.round(storageRes.latest) : null;
    const storageUtil =
      storageVal !== null
        ? Number(((storageVal / SPARK_STORAGE_LIMIT_BYTES) * 100).toFixed(2))
        : null;

    return {
      ok: true,
      period,
      fetchedAt,
      projectId: effectiveProject,
      cloudMonitoringConfigured: true,
      reads: {
        available: readsRes.available,
        value: readsRes.total,
        unit: 'ops',
        reason: readsRes.reason,
      },
      writes: {
        available: writesRes.available,
        value: writesRes.total,
        unit: 'ops',
        reason: writesRes.reason,
      },
      deletes: {
        available: deletesRes.available,
        value: deletesRes.total,
        unit: 'ops',
        reason: deletesRes.reason,
      },
      storageBytes: {
        available: storageVal !== null,
        value: storageVal,
        unit: 'bytes',
        reason: storageRes.reason,
      },
      timeSeries,
      quotas: {
        planLabel: 'Referência Spark / Free Tier Firestore',
        dailyReadLimit: SPARK_DAILY_READ_LIMIT,
        dailyWriteLimit: SPARK_DAILY_WRITE_LIMIT,
        dailyDeleteLimit: SPARK_DAILY_DELETE_LIMIT,
        storageLimitBytes: SPARK_STORAGE_LIMIT_BYTES,
        readUtilizationPercent: calcUtilization(readsRes.total, SPARK_DAILY_READ_LIMIT, cfg.hours),
        writeUtilizationPercent: calcUtilization(writesRes.total, SPARK_DAILY_WRITE_LIMIT, cfg.hours),
        deleteUtilizationPercent: calcUtilization(deletesRes.total, SPARK_DAILY_DELETE_LIMIT, cfg.hours),
        storageUtilizationPercent: storageUtil,
      },
    };
  } catch (err) {
    return {
      ok: true,
      period,
      fetchedAt,
      projectId: effectiveProject,
      cloudMonitoringConfigured: true,
      cloudMonitoringError:
        err instanceof Error ? err.message : 'Erro ao consultar métricas no Google Cloud Monitoring.',
      reads: { available: false, value: null, reason: 'Métrica indisponível' },
      writes: { available: false, value: null, reason: 'Métrica indisponível' },
      deletes: { available: false, value: null, reason: 'Métrica indisponível' },
      storageBytes: { available: false, value: null, reason: 'Métrica indisponível' },
      timeSeries: [],
      quotas: {
        planLabel: 'Referência Spark / Free Tier Firestore',
        dailyReadLimit: SPARK_DAILY_READ_LIMIT,
        dailyWriteLimit: SPARK_DAILY_WRITE_LIMIT,
        dailyDeleteLimit: SPARK_DAILY_DELETE_LIMIT,
        storageLimitBytes: SPARK_STORAGE_LIMIT_BYTES,
        readUtilizationPercent: null,
        writeUtilizationPercent: null,
        deleteUtilizationPercent: null,
        storageUtilizationPercent: null,
      },
    };
  }
}
