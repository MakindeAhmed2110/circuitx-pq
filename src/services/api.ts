export type AccessToken = () => Promise<string>;

export async function authHeaders(accessToken: AccessToken): Promise<Record<string, string>> {
  return { Authorization: `Bearer ${await accessToken()}` };
}

export async function callApi<T>(path: string, body: unknown, accessToken?: AccessToken): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(accessToken ? await authHeaders(accessToken) : {}),
  };
  const response = await fetch(path, { method: 'POST', headers, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error ?? `Request failed (${response.status})`);
  return data as T;
}
