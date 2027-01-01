import type {
  AgentMapResponse,
  AgentRunRequest,
  AgentRunResponse,
  CityProfileId,
  LegacyCityResponse,
  LegacyClosedRoadsResponse,
  LegacyDecisionRequest,
  LegacyDecisionResponse,
  LegacyPowerResponse,
  LegacyResetResponse,
  LegacyRouteResponse,
  LegacyTrafficResponse,
} from '../types/city';

export class ApiError extends Error {
  status: number;
  detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.name = 'ApiError';
    this.status = status;
    this.detail = detail;
  }
}

function formatApiDetail(payload: unknown, status: number): string {
  if (typeof payload === 'object' && payload !== null && 'detail' in payload) {
    const rawDetail = (payload as { detail: unknown }).detail;
    if (typeof rawDetail === 'string') {
      return rawDetail;
    }
    if (Array.isArray(rawDetail)) {
      const messages = rawDetail
        .map((item) => {
          if (typeof item === 'string') return item;
          if (typeof item === 'object' && item !== null && 'msg' in item) {
            const loc =
              'loc' in item && Array.isArray((item as { loc: unknown }).loc)
                ? (item as { loc: unknown[] }).loc
                    .filter((part) => part !== 'body')
                    .join('.')
                : '';
            const msg = String((item as { msg: unknown }).msg);
            return loc ? `${loc}: ${msg}` : msg;
          }
          return null;
        })
        .filter((m): m is string => Boolean(m));
      if (messages.length > 0) {
        return messages.join('; ');
      }
    }
  }
  return `Request failed with HTTP ${status}.`;
}

/* -------------------------------------------------------------------------- */
/*  Centralized API & WebSocket Base URL Configuration                        */
/* -------------------------------------------------------------------------- */

const RAW_API_URL = (import.meta.env.VITE_API_URL ?? '').trim();

/** Normalized HTTP base URL without trailing slash (empty uses local Vite proxy). */
export function resolveApiBaseUrl(raw: string = RAW_API_URL): string {
  return raw.trim().replace(/\/+$/, '');
}

export const API_BASE_URL = resolveApiBaseUrl();

export function buildApiUrl(path: string, base: string = API_BASE_URL): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return base ? `${base}${normalizedPath}` : normalizedPath;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(buildApiUrl(url), {
      ...init,
      headers: {
        Accept: 'application/json',
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...init?.headers,
      },
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unable to reach the FastAPI backend.';
    throw new ApiError(0, `Network error: ${message}`);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ApiError(
      response.status,
      `Invalid JSON response from server (HTTP ${response.status}).`,
    );
  }

  if (!response.ok) {
    throw new ApiError(response.status, formatApiDetail(payload, response.status));
  }

  return payload as T;
}

/* -------------------------------------------------------------------------- */
/*  A. AI Crisis Simulator API (9-Junction Model)                             */
/* -------------------------------------------------------------------------- */

export const agentApi = {
  /** GET /agents/map (defaults to classic profile when omitted) */
  getMap(
    profile: CityProfileId = 'classic',
    signal?: AbortSignal,
  ): Promise<AgentMapResponse> {
    const query =
      profile === 'classic'
        ? ''
        : `?profile=${encodeURIComponent(profile)}`;
    return requestJson<AgentMapResponse>(`/agents/map${query}`, { signal });
  },

  /** POST /agents/run */
  runSimulation(
    body: AgentRunRequest,
    signal?: AbortSignal,
  ): Promise<AgentRunResponse> {
    return requestJson<AgentRunResponse>('/agents/run', {
      method: 'POST',
      body: JSON.stringify(body),
      signal,
    });
  },
};

/* -------------------------------------------------------------------------- */
/*  B. Live City Monitor API (4-Junction Legacy Model)                        */
/* -------------------------------------------------------------------------- */

export const legacyCityApi = {
  /** GET /city */
  getCity(signal?: AbortSignal): Promise<LegacyCityResponse> {
    return requestJson<LegacyCityResponse>('/city', { signal });
  },

  /** GET /route */
  getRoute(signal?: AbortSignal): Promise<LegacyRouteResponse> {
    return requestJson<LegacyRouteResponse>('/route', { signal });
  },

  /** GET /close/{road} */
  closeRoad(road: string): Promise<LegacyClosedRoadsResponse> {
    return requestJson<LegacyClosedRoadsResponse>(
      `/close/${encodeURIComponent(road)}`,
    );
  },

  /** GET /open/{road} */
  openRoad(road: string): Promise<LegacyClosedRoadsResponse> {
    return requestJson<LegacyClosedRoadsResponse>(
      `/open/${encodeURIComponent(road)}`,
    );
  },

  /** GET /traffic/{road}/{cars} */
  setTraffic(road: string, cars: number): Promise<LegacyTrafficResponse> {
    return requestJson<LegacyTrafficResponse>(
      `/traffic/${encodeURIComponent(road)}/${Math.max(0, Math.round(cars))}`,
    );
  },

  /** GET /power/{junction}/{level} */
  setPower(junction: string, level: number): Promise<LegacyPowerResponse> {
    return requestJson<LegacyPowerResponse>(
      `/power/${encodeURIComponent(junction)}/${Math.max(0, Math.round(level))}`,
    );
  },

  /** GET /reset */
  resetCity(): Promise<LegacyResetResponse> {
    return requestJson<LegacyResetResponse>('/reset');
  },

  /** POST /decision */
  submitDecision(
    decision: LegacyDecisionRequest,
  ): Promise<LegacyDecisionResponse> {
    return requestJson<LegacyDecisionResponse>('/decision', {
      method: 'POST',
      body: JSON.stringify(decision),
    });
  },
};

/** Resolve WebSocket URL for WS /ws (https->wss, http->ws, or local Vite proxy). */
export function getCityWebSocketUrl(base: string = API_BASE_URL): string {
  if (base) {
    try {
      const parsed = new URL(base);
      const wsProtocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      const basePath = parsed.pathname.replace(/\/+$/, '');
      return `${wsProtocol}//${parsed.host}${basePath}/ws`;
    } catch {
      // Fall back to same-origin when base is not an absolute URL
    }
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}
