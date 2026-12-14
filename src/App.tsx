import { DeviceList } from './devices/DeviceList';
import { useTenant } from './tenant/useTenantId';
import './App.css';

function App() {
  const { tenantId, setTenantId } = useTenant();

  return (
    <>
      <header className="console-topbar">
          ALPS Console
        <label className="tenant-switcher">
          <span>Current tenant</span>
          <select
            value={tenantId}
            onChange={(event) => {
              const nextTenant = event.target.value;
              if (nextTenant === 'tenant-alpha' || nextTenant === 'tenant-beta') {
                setTenantId(nextTenant);
              }
            }}
          >
            <option value="tenant-alpha">Tenant Alpha</option>
            <option value="tenant-beta">Tenant Beta</option>
          </select>
        </label>
      </header>
      <main className="app-shell">
        <DeviceList />
      </main>
    </>
  );
}

export default App;
