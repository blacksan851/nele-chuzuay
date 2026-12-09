import { auth } from './firebase';

export async function getActiveToken(): Promise<string | null> {
  if (!auth.currentUser) return null;
  return await auth.currentUser.getIdToken();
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
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const rawText = await response.text();

  let data: any = undefined;
  let parsedJson = false;
  if (rawText) {
    try {
      data = JSON.parse(rawText);
      parsedJson = true;
    } catch {
      parsedJson = false;
    }
  } else if (response.status === 204) {
    parsedJson = true;
    data = null;
  }

  if (!response.ok) {
    const message =
      (parsedJson && data && typeof data === 'object' && data.error) ||
      `Erro HTTP ${response.status} em ${url}`;
    throw new Error(message);
  }

  if (!parsedJson) {
    const kind = contentType || 'desconhecido';
    throw new Error(
      `Resposta inválida de ${url} (HTTP ${response.status}, tipo ${kind}). Recarregue a página ou republique a aplicação.`
    );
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
