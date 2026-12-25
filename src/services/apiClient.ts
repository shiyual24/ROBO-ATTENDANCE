/**
 * Backend API client scaffold.
 * No secrets, Google credentials, or service-account keys are ever stored in frontend code.
 * Set VITE_API_BASE_URL when connecting the Node/Express/FastAPI backend.
 */
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ?? '';

export function isBackendConfigured(): boolean {
  return API_BASE_URL.length > 0;
}

export async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  if (!isBackendConfigured()) {
    throw new Error('Backend API is not configured (running in local preview mode).');
  }
  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    credentials: 'include', // Uses secure HttpOnly session cookies from backend
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers ?? {}),
    },
    ...options,
  });

  if (!response.ok) {
    const errorBody = await response.text().catch(() => '');
    throw new Error(errorBody || `Request failed with status ${response.status}`);
  }
  return response.json() as Promise<T>;
}
