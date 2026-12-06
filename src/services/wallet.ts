import { callApi, type AccessToken } from './api';

export function exportPrivateKey(accessToken: AccessToken) {
  return callApi<{ address: string; privateKey: string }>('/api/wallet/export', {}, accessToken);
}
