import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useId } from 'react';
import { useTenantId } from '../tenant/useTenantId';

const GRAPHQL_URL = 'http://localhost:3000/graphql';

type GraphQLResponse<TData> = {
  data?: TData;
  errors?: Array<{ message?: string }>;
};

export type UseQueryResult<TData, TVars extends object> = {
  loading: boolean;
  errors: string[];
  data: TData | undefined;
  refetch: (variables?: TVars, replace?: boolean) => Promise<void>;
  reset: (queryKey?: string) => void;
};

export type UseMutationResult<TData, TVars extends object> = {
  loading: boolean;
  errors: string[];
  mutateData: (variables?: TVars, replace?: boolean) => Promise<TData | undefined>;
};

type GraphQLResult<TData> = {
  data: TData | undefined;
  errors: string[];
};

type QueryOptions<TVars extends object> = {
  variables?: TVars;
  fetchFirst?: boolean;
  queryKey?: string;
};

type QueryState<TData> = {
  loading: boolean;
  errors: string[];
  data: TData | undefined;
  scope: string;
};

type MutationOptions<TVars extends object> = {
  variables?: TVars;
  throwError?: boolean;
};

type MutationState = {
  scope: string;
  loading: boolean;
  errors: string[];
};

type CacheEntry = {
  result?: GraphQLResult<unknown>;
  promise?: Promise<GraphQLResult<unknown>>;
  expiresAt: number;
  tenantId?: string;
  queryKeys: Set<string>;
};

const CACHE_TIME_MS = 30_000;
const requestCache = new Map<string, CacheEntry>();

function variablesKey(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(variablesKey).join(',')}]`;
  }

  if (value !== null && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    const fields = Object.keys(object)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${variablesKey(object[key])}`);
    return `{${fields.join(',')}}`;
  }

  return JSON.stringify(value) ?? 'undefined';
}

function getTenantId(variables: object | undefined): string | undefined {
  const tenantId = (variables as { tenantId?: unknown } | undefined)?.tenantId;
  return typeof tenantId === 'string' ? tenantId : undefined;
}

function cachedRequest<TData>(
  query: string,
  variables: object | undefined,
  queryKey: string,
  force: boolean,
): Promise<GraphQLResult<TData>> {
  const cacheKey = `${query}\u0000${variablesKey(variables)}`;
  let entry = requestCache.get(cacheKey);

  if (entry?.result && entry.expiresAt <= Date.now()) {
    requestCache.delete(cacheKey);
    entry = undefined;
  }

  if (entry) {
    entry.queryKeys.add(queryKey);
    if (entry.promise) {
      return entry.promise as Promise<GraphQLResult<TData>>;
    }
    if (!force && entry.result) {
      return Promise.resolve(entry.result as GraphQLResult<TData>);
    }
  } else {
    entry = {
      expiresAt: 0,
      tenantId: getTenantId(variables),
      queryKeys: new Set([queryKey]),
    };
    requestCache.set(cacheKey, entry);
  }

  const currentEntry = entry;
  const request = requestGraphQL<TData>(query, variables)
    .then((result) => {
      if (requestCache.get(cacheKey) === currentEntry) {
        if (result.errors.length === 0 && result.data !== undefined) {
          currentEntry.result = result;
          currentEntry.expiresAt = Date.now() + CACHE_TIME_MS;
        } else {
          requestCache.delete(cacheKey);
        }
      }
      return result;
    })
    .catch((error: unknown) => {
      if (requestCache.get(cacheKey) === currentEntry) {
        requestCache.delete(cacheKey);
      }
      throw error;
    })
    .finally(() => {
      currentEntry.promise = undefined;
    });

  currentEntry.promise = request as Promise<GraphQLResult<unknown>>;
  return request;
}

export function invalidateQueryKey(queryKey: string): void {
  for (const [cacheKey, entry] of requestCache) {
    if (entry.queryKeys.has(queryKey)) requestCache.delete(cacheKey);
  }
}

export function clearTenantQueryCache(tenantId: string): void {
  for (const [cacheKey, entry] of requestCache) {
    if (entry.tenantId === tenantId) requestCache.delete(cacheKey);
  }
}

export function invalidateTenantQueryKey(tenantId: string, queryKey: string): void {
  invalidateQueryKey(JSON.stringify([tenantId, queryKey]));
}

async function requestGraphQL<TData>(
  query: string,
  variables?: object,
): Promise<GraphQLResult<TData>> {
  const response = await fetch(GRAPHQL_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });

  const result = (await response.json()) as GraphQLResponse<TData>;
  const errors = (result.errors ?? []).map(
    (error) => error.message ?? 'Unknown GraphQL error.',
  );

  if (!response.ok && errors.length === 0) {
    throw new Error(`Request failed with status ${response.status}.`);
  }

  return {
    data: result.data,
    errors,
  };
}

export function useQuery<TData, TVars extends object>(
  query: string,
  options: QueryOptions<TVars>,
): UseQueryResult<TData, TVars> {
  const { variables, fetchFirst = false, queryKey = query } = options;
  const variablesSignature = variablesKey(variables);
  const currentVariables = useRef(variables);
  currentVariables.current = variables;
  const requestId = useRef(0);
  const [state, setState] = useState<QueryState<TData>>({
    loading: false,
    errors: [],
    data: undefined,
    scope: queryKey,
  });

  const runQuery = useCallback(
    async (nextVariables: TVars | undefined, force = false) => {
      const thisRequest = ++requestId.current;

      setState((previous) => ({
        loading: true,
        errors: [],
        data: previous.scope === queryKey ? previous.data : undefined,
        scope: queryKey,
      }));

      try {
        const result = await cachedRequest<TData>(
          query,
          nextVariables,
          queryKey,
          force,
        );
        if (thisRequest !== requestId.current) return;
        setState({
          loading: false,
          errors: result.errors,
          data: result.data,
          scope: queryKey,
        });
      } catch (error) {
        if (thisRequest !== requestId.current) return;
        setState((previous) => ({
          ...previous,
          loading: false,
          errors: [error instanceof Error ? error.message : String(error)],
          data: previous.scope === queryKey ? previous.data : undefined,
          scope: queryKey,
        }));
      }
    },
    [query, queryKey],
  );

  useEffect(() => {
    if (fetchFirst) void runQuery(currentVariables.current);
    return () => {
      requestId.current += 1;
    };
  }, [fetchFirst, query, queryKey, variablesSignature, runQuery]);

  const refetch = useCallback(
    async (nextVariables?: TVars, replace = false) => {
      let mergedVariables = nextVariables;
      if (!replace && currentVariables.current && nextVariables) {
        mergedVariables = { ...currentVariables.current, ...nextVariables } as TVars;
      } else if (!replace && nextVariables === undefined) {
        mergedVariables = currentVariables.current;
      }
      await runQuery(mergedVariables, true);
    },
    [runQuery],
  );

  const reset = useCallback(
    (targetQueryKey?: string) => {
      requestId.current += 1;
      invalidateQueryKey(targetQueryKey ?? queryKey);
      setState({
        loading: false,
        errors: [],
        data: undefined,
        scope: queryKey,
      });
    },
    [queryKey],
  );

  const isCurrentScope = state.scope === queryKey;
  return {
    loading: state.loading || (!isCurrentScope && fetchFirst),
    errors: isCurrentScope ? state.errors : [],
    data: isCurrentScope ? state.data : undefined,
    refetch,
    reset,
  };
}

function addTenant<TVars extends object>(
  variables: TVars | undefined,
  tenantId: string,
): TVars & { tenantId: string } {
  return { ...variables, tenantId } as TVars & { tenantId: string };
}

export function useTenantQuery<TData, TVars extends object>(
  query: string,
  options: QueryOptions<TVars>,
) {
  const tenantId = useTenantId();
  const generatedKey = useId();
  const baseKey = options.queryKey ?? generatedKey;
  const scopedKey = JSON.stringify([tenantId, baseKey]);
  const result = useQuery<TData, TVars & { tenantId: string }>(query, {
    ...options,
    queryKey: scopedKey,
    variables: addTenant(options.variables, tenantId),
  });

  const refetchQuery = result.refetch;
  const resetQuery = result.reset;
  const refetch = useCallback(
    (variables?: TVars, replace?: boolean) =>
      refetchQuery(addTenant(variables, tenantId), replace),
    [refetchQuery, tenantId],
  );
  const reset = useCallback(
    (queryKey?: string) =>
      resetQuery(JSON.stringify([tenantId, queryKey ?? baseKey])),
    [baseKey, resetQuery, tenantId],
  );

  return { ...result, refetch, reset };
}

export function useMutation<TData, TVars extends object>(
  query: string,
  options: MutationOptions<TVars>,
): UseMutationResult<TData, TVars> {
  const scope = variablesKey(options.variables);
  const generation = useRef(0);
  const pendingRequests = useRef(0);
  const [state, setState] = useState<MutationState>({
    scope,
    loading: false,
    errors: [],
  });

  useLayoutEffect(() => {
    generation.current += 1;
    pendingRequests.current = 0;
    return () => {
      generation.current += 1;
    };
  }, [scope]);

  const mutateData = useCallback(
    async (
      variables?: TVars,
      replace = false,
    ): Promise<TData | undefined> => {
      const thisGeneration = generation.current;
      const requestVariables = replace
        ? variables
        : ({
            ...options.variables,
            ...variables,
          } as TVars);

      pendingRequests.current += 1;
      setState({ scope, loading: true, errors: [] });

      let graphQLErrors: string[] | undefined;
      try {
        const result = await requestGraphQL<TData>(query, requestVariables);
        if (options.throwError && result.errors.length > 0) {
          graphQLErrors = result.errors;
          throw new Error(result.errors.join('\n'));
        }

        if (generation.current === thisGeneration) {
          setState((current) => ({ ...current, errors: result.errors }));
          return result.data;
        }
        return undefined;
      } catch (error) {
        const messages =
          graphQLErrors ??
          [error instanceof Error ? error.message : String(error)];
        if (generation.current === thisGeneration) {
          setState((current) => ({ ...current, errors: messages }));
        }
        if (options.throwError) throw error;
        return undefined;
      } finally {
        if (generation.current === thisGeneration) {
          pendingRequests.current -= 1;
          setState((current) => ({
            ...current,
            loading: pendingRequests.current > 0,
          }));
        }
      }
    },
    [options.throwError, options.variables, query, scope],
  );

  const isCurrentScope = state.scope === scope;
  return {
    loading: isCurrentScope && state.loading,
    errors: isCurrentScope ? state.errors : [],
    mutateData,
  };
}

export function useTenantMutation<TData, TVars extends object>(
  query: string,
  options: MutationOptions<TVars>,
) {
  const tenantId = useTenantId();
  const result = useMutation<TData, TVars & { tenantId: string }>(query, {
    ...options,
    variables: addTenant(options.variables, tenantId),
  });
  const mutate = result.mutateData;
  const mutateData = useCallback(
    (variables?: TVars, replace?: boolean) =>
      mutate(addTenant(variables, tenantId), replace),
    [mutate, tenantId],
  );

  return { ...result, mutateData };
}
