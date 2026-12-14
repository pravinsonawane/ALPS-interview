import { useEffect, useRef, useState } from 'react';
import { useTenantQuery } from '../hooks/graphql';
import { useTenantId } from '../tenant/useTenantId';
import { DeviceDetails } from './DeviceDetails';
import { type DeviceState } from './deviceState';

const LIST_DEVICES_QUERY = `
  query ListDevices(
    $tenantId: String!
    $imei: String
    $serialNumber: String
    $stateId: Int
    $page: Int!
    $pageSize: Int!
  ) {
    listDevices(
      tenantId: $tenantId
      imei: $imei
      serialNumber: $serialNumber
      stateId: $stateId
      page: $page
      pageSize: $pageSize
    ) {
      pageInfo {
        total_count
      }
      deviceList {
        id
        serialNumber
        IMEIs {
          imei
          isPrimary
        }
        modelMarketingName
        state {
          id
          name
        }
        lastCheckin
      }
    }
  }
`;

const PAGE_SIZE_OPTIONS = [10, 25, 50];
const SEARCH_DEBOUNCE_MS = 350;

type Device = {
  id: string;
  serialNumber: string;
  IMEIs?: Array<{ imei: string; isPrimary: boolean }> | null;
  modelMarketingName: string;
  state?: DeviceState | null;
  lastCheckin: string;
};

type ListDevicesData = {
  listDevices?: {
    pageInfo?: { total_count?: number } | null;
    deviceList?: Device[] | null;
  } | null;
};

type ListDevicesVariables = {
  page: number;
  pageSize: number;
  imei?: string;
  serialNumber?: string;
  stateId?: number;
};

const STATE_OPTIONS = [
  { id: 1, name: 'Enrolled' },
  { id: 2, name: 'Active' },
  { id: 3, name: 'Locked' },
  { id: 4, name: 'Released' },
];

function formatLastCheckin(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return value;
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export function DeviceList() {
  const tenantId = useTenantId();
  const previousTenantId = useRef(tenantId);
  const [imeiSearch, setImeiSearch] = useState('');
  const [serialSearch, setSerialSearch] = useState('');
  const [debouncedImei, setDebouncedImei] = useState('');
  const [debouncedSerial, setDebouncedSerial] = useState('');
  const [stateId, setStateId] = useState<number | undefined>();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(PAGE_SIZE_OPTIONS[0]);
  const [selection, setSelection] = useState<{
    tenantId: string;
    deviceId: string;
  }>();
  // Shared optimistic overrides keep the list and detail views in sync without mutating query data.
  const [optimisticStates, setOptimisticStates] = useState<
    Record<string, Record<string, DeviceState>>
  >({});

  useEffect(() => {
    if (previousTenantId.current === tenantId) return;
    const previousTenantIdValue = previousTenantId.current;
    previousTenantId.current = tenantId;
    setSelection(undefined);
    setPage(1);
    setOptimisticStates((current) => {
      if (!current[previousTenantIdValue]) return current;
      const next = { ...current };
      delete next[previousTenantIdValue];
      return next;
    });
  }, [tenantId]);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setDebouncedImei(imeiSearch.trim());
      setDebouncedSerial(serialSearch.trim());
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timeout);
  }, [imeiSearch, serialSearch]);

  const { data, errors, loading } = useTenantQuery<
    ListDevicesData,
    ListDevicesVariables
  >(LIST_DEVICES_QUERY, {
    variables: {
      page,
      pageSize,
      imei: debouncedImei || undefined,
      serialNumber: debouncedSerial || undefined,
      stateId,
    },
    fetchFirst: true,
    queryKey: 'device-list',
  });

  const result = data?.listDevices;
  const devices = result?.deviceList ?? [];
  const totalCount = result?.pageInfo?.total_count ?? 0;
  const pageCount = Math.max(1, Math.ceil(totalCount / pageSize));
  const firstItem = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const lastItem = Math.min(page * pageSize, totalCount);
  const selectedDeviceId =
    selection?.tenantId === tenantId ? selection.deviceId : undefined;
  const updateOptimisticState = (deviceId: string, state: DeviceState | undefined) => {
    setOptimisticStates((current) => {
      const tenantStates = { ...(current[tenantId] ?? {}) };
      if (state) tenantStates[deviceId] = state;
      else delete tenantStates[deviceId];

      const next = { ...current };
      if (Object.keys(tenantStates).length === 0) delete next[tenantId];
      else next[tenantId] = tenantStates;
      return next;
    });
  };

  if (selectedDeviceId) {
    return (
      <DeviceDetails
        deviceId={selectedDeviceId}
        optimisticState={optimisticStates[tenantId]?.[selectedDeviceId]}
        onOptimisticStateChange={(state) =>
          updateOptimisticState(selectedDeviceId, state)
        }
        onBack={() => setSelection(undefined)}
      />
    );
  }

  return (
    <section>
        <header className="device-header">
          <div>
            <h1 id="devices-heading">Devices</h1>
          </div>
          <span className="device-count">
            {totalCount.toLocaleString()} {totalCount === 1 ? 'device' : 'devices'}
          </span>
        </header>

        <div className="device-toolbar">
          <div className="field search-field">
            <label htmlFor="imei-search">Search by IMEI</label>
            <input
              id="imei-search"
              type="search"
              placeholder="Enter an IMEI"
              value={imeiSearch}
              onChange={(event) => setImeiSearch(event.target.value)}
            />
          </div>

          <div className="field search-field">
            <label htmlFor="serial-search">Search by serial number</label>
            <input
              id="serial-search"
              type="search"
              placeholder="Enter a serial number"
              value={serialSearch}
              onChange={(event) => setSerialSearch(event.target.value)}
            />
          </div>

          <div className="field state-field">
            <label htmlFor="state-filter">State</label>
            <select
              id="state-filter"
              value={stateId ?? ''}
              onChange={(event) => {
                const value = event.target.value;
                setStateId(value === '' ? undefined : Number(value));
                setPage(1);
              }}
            >
              <option value="">All states</option>
              {STATE_OPTIONS.map((state) => (
                <option key={state.id} value={state.id}>
                  {state.name}
                </option>
              ))}
            </select>
          </div>

          <div className="field page-size-field">
            <label htmlFor="page-size">Rows per page</label>
            <select
              id="page-size"
              value={pageSize}
              onChange={(event) => {
                setPageSize(Number(event.target.value));
                setPage(1);
              }}
            >
              {PAGE_SIZE_OPTIONS.map((size) => (
                <option key={size} value={size}>
                  {size}
                </option>
              ))}
            </select>
          </div>
        </div>

        {errors.length > 0 && (
          <div className="device-feedback device-error" role="alert">
            {errors.join(' ')}
          </div>
        )}
        {loading && (
          <p className="device-feedback" role="status" aria-live="polite">
            Loading devices…
          </p>
        )}

        <div className="device-table-wrap">
          <table className="device-table">
            <thead>
              <tr>
                <th scope="col">Serial number</th>
                <th scope="col">Primary IMEI</th>
                <th scope="col">Model</th>
                <th scope="col">State</th>
                <th scope="col">Last check-in</th>
              </tr>
            </thead>
            <tbody>
              {devices.map((device) => {
                const primaryImei = device.IMEIs?.find((imei) => imei.isPrimary)?.imei;
                const currentState =
                  optimisticStates[tenantId]?.[device.id] ?? device.state;
                return (
                  <tr key={device.id}>
                    <td className="device-serial">
                      <button
                        type="button"
                        className="device-open-button"
                        onClick={() => setSelection({ tenantId, deviceId: device.id })}
                        aria-label={`View details for ${device.serialNumber}`}
                      >
                        {device.serialNumber}
                      </button>
                    </td>
                    <td>{primaryImei ?? '—'}</td>
                    <td>{device.modelMarketingName}</td>
                    <td>
                      <span className="state-badge" data-state={currentState?.name}>
                        {currentState?.name ?? 'Unknown'}
                      </span>
                    </td>
                    <td>{formatLastCheckin(device.lastCheckin)}</td>
                  </tr>
                );
              })}
              {!loading && devices.length === 0 && (
                <tr>
                  <td className="table-message" colSpan={5}>
                    {errors.length > 0
                      ? 'Devices could not be loaded.'
                      : 'No devices match these filters.'}
                  </td>
                </tr>
              )}
              {loading && devices.length === 0 && (
                <tr>
                  <td className="table-message" colSpan={5}>
                    Fetching device records…
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <footer className="pagination">
          <span>
            Showing {firstItem}–{lastItem} of {totalCount.toLocaleString()} devices
          </span>
          <div className="pagination-controls">
            <button
              type="button"
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              disabled={loading || page <= 1}
            >
              Previous
            </button>
            <span aria-live="polite">
              Page {page} of {pageCount}
            </span>
            <button
              type="button"
              onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
              disabled={loading || page >= pageCount}
            >
              Next
            </button>
          </div>
        </footer>
    </section>
  );
}
