import { fetchWithAuth } from '@/services/auth/auth.service';
export async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetchWithAuth(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...init?.headers },
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? 'Solicitud fallida');
  return body as T;
}
