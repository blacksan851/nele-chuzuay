import { auth } from './firebase';

let inMemoryToken: string | null = null;

export function setMemoryToken(token: string | null) {
  inMemoryToken = token;
}

export async function getActiveToken(): Promise<string | null> {
  if (auth.currentUser) {
    const fresh = await auth.currentUser.getIdToken();
    inMemoryToken = fresh;
    return fresh;
  }
  return inMemoryToken;
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const token = await getActiveToken();
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(url, { ...options, headers });
  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : null;

  if (!response.ok) {
    const message = (data && data.error) || `Erro HTTP ${response.status}`;
    throw new Error(message);
  }

  return data as T;
}

export async function downloadProtectedFile(fileId: number, fileName: string) {
  const token = await getActiveToken();
  const res = await fetch(`/api/files/${fileId}/download`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new Error('Falha ao transferir ficheiro.');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
