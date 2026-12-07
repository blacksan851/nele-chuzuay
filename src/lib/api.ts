let inMemoryToken: string | null = null;

export function setMemoryToken(token: string | null) {
  inMemoryToken = token;
}

export function getActiveToken(): string | null {
  return inMemoryToken;
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const token = getActiveToken();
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

  let data: any = null;
  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const message =
      (data && typeof data === 'object' && data.error) || `Erro HTTP ${response.status}`;
    throw new Error(message);
  }

  if (data === null || !contentType.includes('application/json')) {
    throw new Error(
      'Resposta inválida do servidor (API não retornou JSON). Recarregue ou republica a aplicação.'
    );
  }

  return data as T;
}

export async function downloadProtectedFile(fileId: number, fileName: string) {
  const token = getActiveToken();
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
