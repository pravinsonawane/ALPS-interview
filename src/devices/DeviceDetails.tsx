import { useState } from 'react';
import {
  invalidateTenantQueryKey,
  useTenantMutation,
  useTenantQuery,
} from '../hooks/graphql';
import { useTenantId } from '../tenant/useTenantId';
import { DEVICE_STATE_NAMES, type DeviceState } from './deviceState';

const DEVICE_DETAIL_QUERY = `
  query DeviceDetail($tenantId: String!, $deviceId: String!) {
    deviceDetail(tenantId: $tenantId, deviceId: $deviceId) {
      id
      serialNumber
      deviceBrandName
      deviceModelMarketingName
      IMEIs {
        imei
        isPrimary
      }
      imsi
      locale
      state {
        id
        name
      }
      policy {
        id
        name
        color
      }
      serviceType {
        id
        name
        label
      }
      lastCheckin {
        label
        date
        color
      }
      firstEnrollAt
    }
  }
`;

const DEVICE_HISTORY_QUERY = `
  query ListDeviceHistory(
    $tenantId: String!
    $deviceId: String!
    $page: Int!
    $pageSize: Int!
  ) {
    listDeviceHistory(
      tenantId: $tenantId
      deviceId: $deviceId
      page: $page
      pageSize: $pageSize
    ) {
      pageInfo {
        total_count
      }
      histories {
        type
        createdAt
        email
        policyName
        nextPolicyName
        actionName
      }
    }
  }
`;

const LIST_AVAILABLE_ACTIONS_QUERY = `
  query ListAvailableActions($tenantId: String!, $stateId: Int!) {
    listAvailableActions(tenantId: $tenantId, stateId: $stateId) {
      id
      actionName
      policyName
      stateId
      serviceName
    }
  }
`;

const ASSIGN_ACTION_MUTATION = `
  mutation AssignAction(
    $tenantId: String!
    $deviceId: String!
    $actionId: String!
  ) {
    assignAction(
      tenantId: $tenantId
      deviceId: $deviceId
      actionId: $actionId
    )
  }
`;

const HISTORY_PAGE_SIZE = 5;

type DeviceDetail = {
  id: string;
  serialNumber: string;
  deviceBrandName: string;
  deviceModelMarketingName: string;
  IMEIs?: Array<{ imei: string; isPrimary: boolean }> | null;
  imsi?: string | null;
  locale?: string | null;
  state?: { id: number; name: string } | null;
  policy?: { id: string; name: string; color: string } | null;
  serviceType?: { id: string; name: string; label: string } | null;
  lastCheckin?: { label: string; date: string; color: string } | null;
  firstEnrollAt?: string | null;
};

type DeviceDetailData = {
  deviceDetail?: DeviceDetail | null;
};

type HistoryRow = {
  type: string;
  createdAt: string;
  email: string;
  policyName: string;
  nextPolicyName: string;
  actionName: string;
};

type DeviceHistoryData = {
  listDeviceHistory?: {
    pageInfo?: { total_count?: number } | null;
    histories?: HistoryRow[] | null;
  } | null;
};

type DeviceDetailVariables = {
  deviceId: string;
};

type DeviceHistoryVariables = {
  deviceId: string;
  page: number;
  pageSize: number;
};

type AvailableAction = {
  id: string;
  actionName: string;
  policyName: string;
  stateId: number;
  serviceName: string;
};

type AvailableActionsData = {
  listAvailableActions?: AvailableAction[] | null;
};

type AvailableActionsVariables = {
  stateId: number;
};

type AssignActionData = {
  assignAction: boolean;
};

type AssignActionVariables = {
  deviceId: string;
  actionId?: string;
};

function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return value;
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function DetailField({
  label,
  value,
}: {
  label: string;
  value: string | number | null | undefined;
}) {
  return (
    <div className="detail-field">
      <dt>{label}</dt>
      <dd>{value ?? '—'}</dd>
    </div>
  );
}

export function DeviceDetails({
  deviceId,
  optimisticState,
  onOptimisticStateChange,
  onBack,
}: {
  deviceId: string;
  optimisticState?: DeviceState;
  onOptimisticStateChange: (state: DeviceState | undefined) => void;
  onBack: () => void;
}) {
  const tenantId = useTenantId();
  const [historyPagination, setHistoryPagination] = useState({ deviceId, page: 1 });
  const historyPage =
    historyPagination.deviceId === deviceId ? historyPagination.page : 1;
  const [actionFeedback, setActionFeedback] = useState<{
    deviceId: string;
    message: string;
  }>();
  const detailResult = useTenantQuery<DeviceDetailData, DeviceDetailVariables>(
    DEVICE_DETAIL_QUERY,
    {
      variables: { deviceId },
      fetchFirst: true,
      queryKey: `device-detail:${deviceId}`,
    },
  );
  const effectiveState = optimisticState ?? detailResult.data?.deviceDetail?.state;
  const actionsResult = useTenantQuery<
    AvailableActionsData,
    AvailableActionsVariables
  >(LIST_AVAILABLE_ACTIONS_QUERY, {
    variables: { stateId: effectiveState?.id ?? 0 },
    fetchFirst: effectiveState !== undefined,
    queryKey: `device-actions:${deviceId}`,
  });
  const assignAction = useTenantMutation<AssignActionData, AssignActionVariables>(
    ASSIGN_ACTION_MUTATION,
    { variables: { deviceId }, throwError: true },
  );
  const historyResult = useTenantQuery<DeviceHistoryData, DeviceHistoryVariables>(
    DEVICE_HISTORY_QUERY,
    {
      variables: {
        deviceId,
        page: historyPage,
        pageSize: HISTORY_PAGE_SIZE,
      },
      fetchFirst: true,
      queryKey: `device-history:${deviceId}`,
    },
  );

  const detail = detailResult.data?.deviceDetail;
  const historyData = historyResult.data?.listDeviceHistory;
  const histories = historyData?.histories ?? [];
  const historyTotal = historyData?.pageInfo?.total_count ?? 0;
  const historyPageCount = Math.max(
    1,
    Math.ceil(historyTotal / HISTORY_PAGE_SIZE),
  );
  const primaryImei = detail?.IMEIs?.find((imei) => imei.isPrimary)?.imei;
  const secondaryImei = detail?.IMEIs?.find((imei) => !imei.isPrimary)?.imei;
  const lockAction = actionsResult.data?.listAvailableActions?.find(
    (action) => action.actionName === 'Lock device',
  );
  const actionError =
    actionFeedback?.deviceId === deviceId ? actionFeedback.message : undefined;

  function updateHistoryPage(
    update: number | ((currentPage: number) => number),
  ) {
    setHistoryPagination((current) => {
      const currentPage = current.deviceId === deviceId ? current.page : 1;
      return {
        deviceId,
        page: typeof update === 'function' ? update(currentPage) : update,
      };
    });
  }

  async function handleLockDevice() {
    if (!lockAction || !effectiveState || assignAction.loading) return;

    const previousOptimisticState = optimisticState;
    const nextState: DeviceState = {
      id: lockAction.stateId,
      name: DEVICE_STATE_NAMES[lockAction.stateId] ?? 'UNKNOWN',
    };
    setActionFeedback(undefined);
    onOptimisticStateChange(nextState);

    try {
      const result = await assignAction.mutateData({
        deviceId,
        actionId: lockAction.id,
      });
      if (!result?.assignAction) {
        throw new Error('The lock action was not accepted.');
      }
      setHistoryPagination({ deviceId, page: 1 });
      invalidateTenantQueryKey(tenantId, `device-detail:${deviceId}`);
      invalidateTenantQueryKey(tenantId, `device-history:${deviceId}`);
      await Promise.all([
        detailResult.refetch({ deviceId }, true),
        historyResult.refetch(
          { deviceId, page: 1, pageSize: HISTORY_PAGE_SIZE },
          true,
        ),
      ]);
    } catch (error) {
      onOptimisticStateChange(previousOptimisticState);
      setActionFeedback({
        deviceId,
        message: error instanceof Error ? error.message : 'The lock action failed.',
      });
    }
  }

  return (
    <section className="device-details" aria-labelledby="device-detail-heading">
      <button type="button" className="back-button" onClick={onBack}>
        <span aria-hidden="true">←</span> Back to devices
      </button>

      <header className="device-header detail-header">
        <div>
          <p className="eyebrow">Inventory / Device details</p>
          <h1 id="device-detail-heading">
            {detail?.serialNumber ?? 'Device details'}
          </h1>
          <p className="device-subtitle">Device ID: {deviceId}</p>
        </div>
        {detailResult.loading && (
          <span className="device-count" role="status">
            Loading details…
          </span>
        )}
      </header>

      {detailResult.errors.length > 0 && (
        <div className="device-feedback device-error" role="alert">
          {detailResult.errors.join(' ')}
        </div>
      )}

      {detail && (
        <section className="detail-card" aria-label="Device information">
          <div className="detail-card-heading">
            <h2>Device information</h2>
            <button
              type="button"
              className="lock-button"
              onClick={handleLockDevice}
              disabled={
                !lockAction ||
                actionsResult.loading ||
                assignAction.loading ||
                effectiveState?.name === 'LOCKED'
              }
            >
              {assignAction.loading ? 'Locking…' : 'Lock device'}
            </button>
          </div>
          {actionsResult.errors.length > 0 && (
            <div className="device-feedback device-error" role="alert">
              {actionsResult.errors.join(' ')}
            </div>
          )}
          {assignAction.errors.length > 0 && !actionError && (
            <div className="device-feedback device-error" role="alert">
              {assignAction.errors.join(' ')}
            </div>
          )}
          {actionError && (
            <div className="device-feedback device-error" role="alert">
              {actionError}
            </div>
          )}
          {actionsResult.loading && (
            <p className="device-feedback" role="status">
              Loading available actions…
            </p>
          )}
          {!actionsResult.loading &&
            actionsResult.errors.length === 0 &&
            !lockAction && (
              <p className="device-feedback">No lock action is available for this state.</p>
            )}
          <dl className="detail-grid">
            <DetailField label="Serial number" value={detail.serialNumber} />
            <DetailField label="Primary IMEI" value={primaryImei} />
            <DetailField label="Secondary IMEI" value={secondaryImei} />
            <DetailField label="Brand" value={detail.deviceBrandName} />
            <DetailField label="Model" value={detail.deviceModelMarketingName} />
            <DetailField label="State" value={effectiveState?.name} />
            <DetailField label="Policy" value={detail.policy?.name} />
            <DetailField label="Service type" value={detail.serviceType?.label} />
            <DetailField label="IMSI" value={detail.imsi} />
            <DetailField label="Locale" value={detail.locale} />
            <DetailField
              label={detail.lastCheckin?.label ?? 'Last check-in'}
              value={formatDateTime(detail.lastCheckin?.date)}
            />
            <DetailField
              label="First enrolled"
              value={formatDateTime(detail.firstEnrollAt)}
            />
          </dl>
        </section>
      )}

      {!detail && !detailResult.loading && detailResult.errors.length === 0 && (
        <p className="device-feedback">No details are available for this device.</p>
      )}

      <section className="detail-card history-card" aria-labelledby="history-heading">
        <header className="history-header">
          <div>
            <p className="eyebrow">Audit trail</p>
            <h2 id="history-heading">Device history</h2>
          </div>
          <span className="device-count">
            {historyTotal.toLocaleString()} events
          </span>
        </header>

        {historyResult.errors.length > 0 && (
          <div className="device-feedback device-error" role="alert">
            {historyResult.errors.join(' ')}
          </div>
        )}
        {historyResult.loading && (
          <p className="device-feedback" role="status">
            Loading history…
          </p>
        )}

        <div className="device-table-wrap">
          <table className="device-table history-table">
            <thead>
              <tr>
                <th scope="col">Timestamp</th>
                <th scope="col">Event</th>
                <th scope="col">Policy transition</th>
                <th scope="col">Action</th>
                <th scope="col">Operator</th>
              </tr>
            </thead>
            <tbody>
              {histories.map((history, index) => (
                <tr key={`${history.createdAt}-${history.type}-${index}`}>
                  <td>{formatDateTime(history.createdAt)}</td>
                  <td>{history.type}</td>
                  <td>
                    {history.policyName} → {history.nextPolicyName}
                  </td>
                  <td>{history.actionName}</td>
                  <td>{history.email}</td>
                </tr>
              ))}
              {!historyResult.loading && histories.length === 0 && (
                <tr>
                  <td className="table-message" colSpan={5}>
                    {historyResult.errors.length > 0
                      ? 'History could not be loaded.'
                      : 'No history is available for this device.'}
                  </td>
                </tr>
              )}
              {historyResult.loading && histories.length === 0 && (
                <tr>
                  <td className="table-message" colSpan={5}>
                    Fetching audit events…
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <footer className="pagination">
          <span>
            Showing{' '}
            {historyTotal === 0
              ? 0
              : (historyPage - 1) * HISTORY_PAGE_SIZE + 1}
            –{Math.min(historyPage * HISTORY_PAGE_SIZE, historyTotal)} of{' '}
            {historyTotal.toLocaleString()} events
          </span>
          <div className="pagination-controls">
            <button
              type="button"
              onClick={() =>
                updateHistoryPage((current) => Math.max(1, current - 1))
              }
              disabled={historyResult.loading || historyPage <= 1}
            >
              Previous
            </button>
            <span aria-live="polite">
              Page {historyPage} of {historyPageCount}
            </span>
            <button
              type="button"
              onClick={() =>
                updateHistoryPage((current) =>
                  Math.min(historyPageCount, current + 1),
                )
              }
              disabled={historyResult.loading || historyPage >= historyPageCount}
            >
              Next
            </button>
          </div>
        </footer>
      </section>
    </section>
  );
}
