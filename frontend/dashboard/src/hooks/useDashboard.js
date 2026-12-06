import { useInvoke } from './useInvoke.js';

export function useDashboard(filters = {}) {
  const { site = null, days = '90' } = filters;
  return useInvoke('getDashboard', {
    site: site || undefined,
    days: days ? Number(days) : 90,
  });
}
