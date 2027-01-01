import { createContext, use, useSyncExternalStore } from 'react';
import type { Service, Snapshot } from '../core/service.ts';

export const ServiceContext = createContext<Service | null>(null);

export function useService(): Service {
  const service = use(ServiceContext);
  if (!service) throw new Error('no service');
  return service;
}
export function useSnapshot(): Snapshot {
  const service = useService();
  return useSyncExternalStore(service.subscribe, service.snapshot);
}
