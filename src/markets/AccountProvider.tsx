import type { ReactNode } from 'react';
import { AccountContext, useAccountData } from '../hooks/useAccount';

export function AccountProvider({ children }: { children: ReactNode }) {
  return <AccountContext.Provider value={useAccountData()}>{children}</AccountContext.Provider>;
}
