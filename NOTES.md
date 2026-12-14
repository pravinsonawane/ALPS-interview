# GraphQL hooks

- **Race protection:** Each query gets a new request number when it starts.
  Only the newest request can update the screen, so a slower, older response
  cannot overwrite newer data.

- **Tenant ID and cached data:** `useTenantQuery` and `useTenantMutation` get
  the current `tenantId` from React context and add it to the request variables.
  When the tenant changes, the previous tenant's cached results are cleared,
  and tenant-specific query state prevents old data from appearing.

- **Cache TTL:** Successful results without GraphQL errors stay in the cache
  for 30 seconds. This avoids repeat requests during nearby navigation, while
  keeping device and policy data from staying stale for too long.

- **Optimistic update:** The list keeps one temporary device-state value per
  tenant and device. The list row and detail panel both read that same value,
  so both show the new state right away; if locking fails, the old state is
  restored. I rejected separate updates for each view because they could
  disagree, and rejected using the request cache as screen state because it
  does not notify the UI when it changes.

- **Partial GraphQL response:** If the server returns both data and errors, the
  hook keeps both instead of throwing away useful data. The UI shows the fields
  that arrived, shows a dash for missing detail fields, and displays the
  errors so the user can see what did not load.

- **Not done / next:** The cache does not track individual devices, remove old
  entries automatically, or send live updates. Next, I would add a way to find
  and refresh every cached query that contains a changed device
