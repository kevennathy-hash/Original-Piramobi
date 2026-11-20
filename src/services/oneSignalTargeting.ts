import type { UserRole } from '../types';

export type PushTargetAudience = 'all' | 'passenger' | 'driver' | 'online_drivers' | 'admin';

export interface OneSignalTargetInput {
  externalUserIds?: string[];
  targetAudience?: PushTargetAudience;
  targetRole?: UserRole;
}

export interface OneSignalTargetClause {
  include_aliases?: { external_id: string[] };
  included_segments?: string[];
  filters?: Array<
    | { field: 'tag'; key: string; relation: '='; value: string }
    | { operator: 'AND' | 'OR' }
  >;
}

/**
 * Pure helper that converts PiraMobi recipient targeting into the exact
 * OneSignal REST API v1 targeting fields (`include_aliases`, `included_segments`, or `filters`).
 */
export function buildOneSignalTargetClause(
  input: OneSignalTargetInput
): OneSignalTargetClause | null {
  const externalIds = Array.isArray(input.externalUserIds)
    ? Array.from(
        new Set(
          input.externalUserIds
            .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
            .map((id) => id.trim())
        )
      ).slice(0, 50)
    : [];

  if (externalIds.length > 0) {
    return {
      include_aliases: { external_id: externalIds },
    };
  }

  const audience = input.targetAudience || input.targetRole;
  if (!audience) {
    return null;
  }

  if (audience === 'all') {
    return {
      included_segments: ['Subscribed Users'],
    };
  }

  if (audience === 'online_drivers') {
    return {
      filters: [
        { field: 'tag', key: 'role', relation: '=', value: 'driver' },
        { operator: 'AND' },
        { field: 'tag', key: 'driver_online', relation: '=', value: 'true' },
      ],
    };
  }

  return {
    filters: [{ field: 'tag', key: 'role', relation: '=', value: audience }],
  };
}
