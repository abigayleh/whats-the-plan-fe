import { apiFetch } from './client';

const qs = (obj) => new URLSearchParams(obj).toString();

// Calendar tasks arrive as expanded occurrences; task mutations go through api/lists.
// Saves the caller's own order for one day's to-dos (position = index).
export const order = (taskIds) => apiFetch('/api/tasks/order', { method: 'PUT', body: { taskIds } });
export const calendar = ({ start, end }) => apiFetch(`/api/tasks/calendar?${qs({ start, end })}`);
