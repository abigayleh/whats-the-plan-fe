import { useState, useEffect, useCallback } from 'react';
import * as eventsApi from '../api/events';
import * as tasksApi from '../api/tasks';
import useSocketEvents from './useSocketEvents';
import { adaptEvent, adaptCalendarTask } from '../api/adapters';
import { readCache, writeCache } from '../utils/cache';

const EVENTS = ['event:created', 'event:updated', 'event:deleted', 'task:created', 'task:updated', 'task:deleted', 'tasks:arranged'];

const adaptAll = (events, tasks) => [...events.map(adaptEvent), ...tasks.map(adaptCalendarTask)];

// The last fetched range is kept, so reloading onto the same view draws it before the fetch lands.
function cachedItems(start, end) {
  const cached = readCache('calendar');
  return cached?.start === start && cached.end === end ? adaptAll(cached.events, cached.tasks) : [];
}

// Fetches events + due-tasks for a visible range and keeps them fresh over sockets.
export default function useCalendarItems(startISO, endISO) {
  const [items, setItems] = useState(() => cachedItems(startISO, endISO));

  const refetch = useCallback(async () => {
    if (!startISO || !endISO) return;
    try {
      const [events, tasks] = await Promise.all([
        eventsApi.list({ start: startISO, end: endISO }),
        tasksApi.calendar({ start: startISO, end: endISO }),
      ]);
      writeCache('calendar', {
        start: startISO, end: endISO, events, tasks,
      });
      setItems(adaptAll(events, tasks));
    } catch {
      // ignore — keep the last known items
    }
  }, [startISO, endISO]);

  useEffect(() => { refetch(); }, [refetch]);
  useSocketEvents(EVENTS, refetch);

  return { items, refetch };
}
