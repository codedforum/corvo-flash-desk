export interface RankedEndpointInput {
  url: string;
  label?: string;
}

export interface EndpointState {
  ewma?: number;
  fails?: number;
  downUntil?: number;
  lastOk?: number;
  lastFail?: number;
  lastStatus?: number;
}

export interface RankedEndpoint extends RankedEndpointInput {
  index: number;
  down: boolean;
  downFor: number;
  ewma: number | null;
  fails: number;
}

export const DEFAULT_EWMA_MS: number;
export function hostOf(url: string): string;
export function rankEndpoints(endpoints?: RankedEndpointInput[], state?: Record<string, EndpointState>, now?: number): RankedEndpoint[];
export function recordSuccess(state: Record<string, EndpointState>, url: string, ms: number, now?: number): Record<string, EndpointState>;
export function recordFailure(state: Record<string, EndpointState>, url: string, status: number, now?: number): Record<string, EndpointState>;
