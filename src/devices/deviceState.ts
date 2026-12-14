export type DeviceState = {
  id: number;
  name: string;
};

export const DEVICE_STATE_NAMES: Record<number, string> = {
  1: 'ENROLLED',
  2: 'ACTIVE',
  3: 'LOCKED',
  4: 'RELEASED',
};
