import { useContext } from 'react';
import { TenantContext, type TenantContextValue } from './context';

export function useTenantId(): string {
  const tenant = useContext(TenantContext);
  if (!tenant) {
    throw new Error('Tenant hooks must be used inside a TenantProvider.');
  }
  return tenant.tenantId;
}

export function useTenant(): TenantContextValue {
  const tenant = useContext(TenantContext);
  if (!tenant) {
    throw new Error('Tenant controls must be used inside a TenantProvider.');
  }
  return tenant;
}
