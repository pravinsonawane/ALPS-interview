import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { clearTenantQueryCache } from '../hooks/graphql';
import { TenantContext, type TenantId } from './context';

export function TenantProvider({
  initialTenantId = 'tenant-alpha',
  children,
}: {
  initialTenantId?: TenantId;
  children: ReactNode;
}) {
  const [tenantId, setTenantIdState] = useState(initialTenantId);
  const setTenantId = useCallback(
    (nextTenantId: TenantId) => {
      if (nextTenantId === tenantId) return;
      clearTenantQueryCache(tenantId);
      setTenantIdState(nextTenantId);
    },
    [tenantId],
  );
  const value = useMemo(() => ({ tenantId, setTenantId }), [tenantId, setTenantId]);

  return <TenantContext.Provider value={value}>{children}</TenantContext.Provider>;
}
