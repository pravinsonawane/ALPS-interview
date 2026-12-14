// @vitest-environment jsdom

import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TenantProvider } from '../tenant/TenantProvider';
import { useTenant } from '../tenant/useTenantId';
import { useQuery, useTenantMutation, useTenantQuery } from './graphql';

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
};

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

function response(value: string): Response {
  return {
    ok: true,
    status: 200,
    json: async () => ({ data: { value } }),
  } as Response;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('simple useQuery', () => {
  it('clears local state and ignores the response after reset', async () => {
    const request = deferred<Response>();
    const requestId = `${Date.now()}-${Math.random()}`;
    vi.stubGlobal(
      'fetch',
      vi.fn(() => request.promise),
    );

    const { result } = renderHook(() =>
      useQuery<{ value: string }, { requestId: string }>(
        'query ResetRequest { value }',
        {
          variables: { requestId },
          fetchFirst: true,
          queryKey: 'reset-request',
        },
      ),
    );

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    act(() => result.current.reset());
    expect(result.current.data).toBeUndefined();
    expect(result.current.loading).toBe(false);

    await act(async () => {
      request.resolve(response('stale'));
    });

    expect(result.current.data).toBeUndefined();
  });

  it('keeps partial data when the GraphQL response also contains errors', async () => {
    const requestId = `${Date.now()}-${Math.random()}`;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          data: { value: 'resolved field' },
          errors: [{ message: 'Another field failed' }],
        }),
      })),
    );

    const { result } = renderHook(() =>
      useQuery<{ value?: string }, { requestId: string }>(
        'query PartialResult { value }',
        {
          variables: { requestId },
          fetchFirst: true,
        },
      ),
    );

    await waitFor(() => {
      expect(result.current.data).toEqual({ value: 'resolved field' });
      expect(result.current.errors).toEqual(['Another field failed']);
    });
  });

  it('ignores a mutation result from the tenant that was switched away from', async () => {
    const request = deferred<Response>();
    vi.stubGlobal(
      'fetch',
      vi.fn(() => request.promise),
    );

    const { result } = renderHook(
      () => {
        const tenant = useTenant();
        const mutation = useTenantMutation<
          { updated: boolean },
          { deviceId: string }
        >('mutation UpdateDevice { updated }', {
          variables: { deviceId: 'device-1' },
        });
        return { tenant, mutation };
      },
      {
        wrapper: ({ children }) => (
          <TenantProvider initialTenantId="tenant-alpha">
            {children}
          </TenantProvider>
        ),
      },
    );

    let mutationPromise!: Promise<{ updated: boolean } | undefined>;
    act(() => {
      mutationPromise = result.current.mutation.mutateData();
    });

    act(() => result.current.tenant.setTenantId('tenant-beta'));
    expect(result.current.mutation.errors).toEqual([]);
    expect(result.current.mutation.loading).toBe(false);

    await act(async () => {
      request.resolve({
        ok: true,
        status: 200,
        json: async () => ({ errors: [{ message: 'Old tenant error' }] }),
      } as Response);
      await mutationPromise;
    });

    expect(result.current.mutation.errors).toEqual([]);
    expect(result.current.mutation.loading).toBe(false);
  });

  it('injects tenant variables and throws GraphQL errors from a mutation', async () => {
    let requestBody = '';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
        requestBody = String(init?.body);
        return {
          ok: true,
          status: 200,
          json: async () => ({ errors: [{ message: 'Action rejected' }] }),
        } as Response;
      }),
    );

    const { result } = renderHook(
      () =>
        useTenantMutation<
          { assignAction: boolean },
          { deviceId: string; actionId?: string }
        >('mutation AssignAction { assignAction }', {
          variables: { deviceId: 'device-1' },
          throwError: true,
        }),
      {
        wrapper: ({ children }) => (
          <TenantProvider initialTenantId="tenant-alpha">
            {children}
          </TenantProvider>
        ),
      },
    );

    await act(async () => {
      await expect(
        result.current.mutateData({
          deviceId: 'device-1',
          actionId: 'lock-action',
        }),
      ).rejects.toThrow('Action rejected');
    });

    expect(JSON.parse(requestBody).variables).toEqual({
      tenantId: 'tenant-alpha',
      deviceId: 'device-1',
      actionId: 'lock-action',
    });
    expect(result.current.errors).toEqual(['Action rejected']);
  });

  it('injects the active tenant and hides old data during a tenant switch', async () => {
    const requests: Array<{ request: Deferred<Response>; body: string }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: RequestInfo | URL, init?: RequestInit) => {
        const request = deferred<Response>();
        requests.push({ request, body: String(init?.body) });
        return request.promise;
      }),
    );

    const { result } = renderHook(
      () => {
        const tenant = useTenant();
        const query = useTenantQuery<{ value: string }, Record<string, never>>(
          'query TenantTest { value }',
          { fetchFirst: true, queryKey: 'tenant-test' },
        );
        return { tenantId: tenant.tenantId, setTenantId: tenant.setTenantId, query };
      },
      {
        wrapper: ({ children }) => (
          <TenantProvider initialTenantId="tenant-alpha">
            {children}
          </TenantProvider>
        ),
      },
    );

    await waitFor(() => expect(requests).toHaveLength(1));
    expect(JSON.parse(requests[0].body).variables.tenantId).toBe('tenant-alpha');
    await act(async () => {
      requests[0].request.resolve(response('alpha data'));
    });
    await waitFor(() =>
      expect(result.current.query.data).toEqual({ value: 'alpha data' }),
    );

    act(() => result.current.setTenantId('tenant-beta'));
    expect(result.current.query.data).toBeUndefined();
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(JSON.parse(requests[1].body).variables.tenantId).toBe('tenant-beta');

    await act(async () => {
      requests[1].request.resolve(response('beta data'));
    });
    await waitFor(() =>
      expect(result.current.query.data).toEqual({ value: 'beta data' }),
    );
  });

  it('shares one in-flight request between identical queries', async () => {
    const request = deferred<Response>();
    const fetchMock = vi.fn(() => request.promise);
    vi.stubGlobal('fetch', fetchMock);
    const variables = { requestId: `${Date.now()}-${Math.random()}` };

    const { result } = renderHook(() => ({
      first: useQuery<{ value: string }, typeof variables>(
        'query SharedRequest { value }',
        { variables, fetchFirst: true },
      ),
      second: useQuery<{ value: string }, typeof variables>(
        'query SharedRequest { value }',
        { variables, fetchFirst: true },
      ),
    }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await act(async () => {
      request.resolve(response('shared'));
    });

    await waitFor(() => {
      expect(result.current.first.data).toEqual({ value: 'shared' });
      expect(result.current.second.data).toEqual({ value: 'shared' });
    });
  });

  it('ignores an older response that arrives after the latest response', async () => {
    const requests: Deferred<Response>[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(() => {
        const request = deferred<Response>();
        requests.push(request);
        return request.promise;
      }),
    );

    const { result, rerender } = renderHook(
      ({ term }: { term: string }) =>
        useQuery<{ value: string }, { term: string }>('query Race { value }', {
          variables: { term },
          fetchFirst: true,
          queryKey: 'simple-race',
        }),
      { initialProps: { term: 'older' } },
    );

    await waitFor(() => expect(requests).toHaveLength(1));
    rerender({ term: 'newer' });
    await waitFor(() => expect(requests).toHaveLength(2));

    await act(async () => {
      requests[1].resolve(response('newer'));
    });
    await waitFor(() => expect(result.current.data).toEqual({ value: 'newer' }));

    await act(async () => {
      requests[0].resolve(response('older'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(result.current.data).toEqual({ value: 'newer' });
  });
});
