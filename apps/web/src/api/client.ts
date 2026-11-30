import type {
  AssistantMessageInput,
  AssistantResponseDto,
  AssistantTurnDto,
  AuthUserDto,
  BookingDto,
  CollectorProgressStatus,
  CreateBookingInput,
  PickupDraftDto,
} from '@bing/shared';

const API_BASE = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/+$/, '');

let inMemoryAccessToken: string | null = null;

export function setAccessToken(token: string | null): void {
  inMemoryAccessToken = token;
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function parseError(res: Response): Promise<ApiClientError> {
  try {
    const body = (await res.json()) as {
      error?: { code?: string; message?: string };
    };
    return new ApiClientError(
      res.status,
      body.error?.code ?? 'REQUEST_FAILED',
      body.error?.message ?? `Request failed (${res.status})`,
    );
  } catch {
    return new ApiClientError(res.status, 'REQUEST_FAILED', `Request failed (${res.status})`);
  }
}

async function request<T>(path: string, init: RequestInit = {}, allowRefresh = true): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryAccessToken) {
    headers.set('Authorization', `Bearer ${inMemoryAccessToken}`);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
    credentials: 'include',
  });

  if (res.status === 401 && allowRefresh && path !== '/auth/login' && path !== '/auth/refresh') {
    const refreshRes = await fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    });
    if (refreshRes.ok) {
      const refreshed = (await refreshRes.json()) as { accessToken: string };
      setAccessToken(refreshed.accessToken);
      return request<T>(path, init, false);
    }
    setAccessToken(null);
  }

  if (!res.ok) {
    throw await parseError(res);
  }

  return (await res.json()) as T;
}

export interface ResidentAddressDto {
  id: string;
  label: string;
  flatOrHouse: string;
  streetLine: string;
  wardOrArea: string;
  landmark: string | null;
  city: string;
  pincode: string;
  isDefault: boolean;
}

export async function login(
  identifier: string,
  password: string,
): Promise<{ accessToken: string; user: AuthUserDto }> {
  const data = await request<{ accessToken: string; user: AuthUserDto }>(
    '/auth/login',
    {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    },
    false,
  );
  setAccessToken(data.accessToken);
  return data;
}

export async function restoreSession(): Promise<AuthUserDto | null> {
  try {
    const res = await fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { accessToken: string; user: AuthUserDto };
    setAccessToken(data.accessToken);
    return data.user;
  } catch {
    return null;
  }
}

export async function logout(): Promise<void> {
  try {
    await request<{ ok: boolean }>('/auth/logout', { method: 'POST' }, false);
  } finally {
    setAccessToken(null);
  }
}

export async function getResidentAddresses(): Promise<ResidentAddressDto[]> {
  const data = await request<{ addresses: ResidentAddressDto[] }>('/resident/addresses');
  return data.addresses;
}

export async function getResidentBookings(): Promise<BookingDto[]> {
  const data = await request<{ bookings: BookingDto[] }>('/bookings');
  return data.bookings;
}

export async function createBooking(payload: CreateBookingInput): Promise<BookingDto> {
  const data = await request<{ booking: BookingDto }>('/bookings', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return data.booking;
}

export async function getCollectorJobs(): Promise<{
  availableJobs: BookingDto[];
  assignedJobs: BookingDto[];
}> {
  return request<{ availableJobs: BookingDto[]; assignedJobs: BookingDto[] }>('/collector/jobs');
}

export async function acceptCollectorJob(jobId: string): Promise<BookingDto> {
  const data = await request<{ job: BookingDto }>(`/collector/jobs/${jobId}/accept`, {
    method: 'POST',
  });
  return data.job;
}

export async function updateCollectorJobStatus(
  jobId: string,
  status: CollectorProgressStatus,
): Promise<BookingDto> {
  const data = await request<{ job: BookingDto }>(`/collector/jobs/${jobId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ status }),
  });
  return data.job;
}

export async function getAssistantState(): Promise<{
  draft: PickupDraftDto | null;
  turns: AssistantTurnDto[];
  providerInfo: AssistantResponseDto['providerInfo'];
}> {
  return request('/assistant/state');
}

export async function sendAssistantMessage(
  payload: AssistantMessageInput,
): Promise<AssistantResponseDto> {
  return request<AssistantResponseDto>('/assistant/message', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function clearAssistantSession(): Promise<void> {
  await request<{ cleared: boolean }>('/assistant/session', { method: 'DELETE' });
}

export async function confirmPickupDraft(draftId: string): Promise<BookingDto> {
  const data = await request<{ booking: BookingDto }>(`/pickup-drafts/${draftId}/confirm`, {
    method: 'POST',
  });
  return data.booking;
}

export async function discardPickupDraft(draftId: string): Promise<void> {
  await request<{ abandoned: boolean }>(`/pickup-drafts/${draftId}`, {
    method: 'DELETE',
  });
}
