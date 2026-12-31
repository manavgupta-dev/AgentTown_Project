import type {
  AgentMapResponse,
  AgentRunRequest,
  AgentRunResponse,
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

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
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
    const detail =
      typeof payload === 'object' && payload !== null && 'detail' in payload
        ? String((payload as { detail: unknown }).detail)
        : `Request failed with HTTP ${response.status}.`;
    throw new ApiError(response.status, detail);
  }

  return payload as T;
}

/* -------------------------------------------------------------------------- */
/*  A. AI Crisis Simulator API (9-Junction Model)                             */
/* -------------------------------------------------------------------------- */

export const agentApi = {
  /** GET /agents/map */
  getMap(signal?: AbortSignal): Promise<AgentMapResponse> {
    return requestJson<AgentMapResponse>('/agents/map', { signal });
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

/** Resolve proxied WebSocket URL for WS /ws */
export function getCityWebSocketUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}
