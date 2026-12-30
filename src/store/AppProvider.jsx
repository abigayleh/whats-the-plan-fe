import {
  useMemo, useState, useEffect, useCallback, useRef,
} from 'react';
import AppContext from './AppContext';
import useAuth from '../hooks/useAuth';
import * as groupsApi from '../api/groups';
import * as listsApi from '../api/lists';
import * as attachmentsApi from '../api/attachments';
import {
  adaptGroup, adaptList, adaptTask, toBeTask,
} from '../api/adapters';
import useSocketEvents from '../hooks/useSocketEvents';
import { DEFAULT_PERSONAL_SPACE } from '../mocks/groups';
import {
  getTaskDay, isTaskDoneOnDay, isTaskOnDay, tickDayFor,
} from '../utils/tasks';
import { isSameDay, noonOf } from '../utils/date';
import { captureError } from '../utils/sentry';
import { readCache, writeCache } from '../utils/cache';

// Read-only views over tasks the user can already see, so they're derived here
// rather than fetched — no second source of truth to keep in sync.
const SYSTEM_LISTS = [
  {
    id: 'l-overdue', name: 'Overdue', groupId: null, icon: null, isSystem: true,
  },
  {
    id: 'l-assigned', name: 'Assigned to Me', groupId: null, icon: null, isSystem: true,
  },
  {
    id: 'l-due-today', name: 'Due Today', groupId: null, icon: null, isSystem: true,
  },
];

const GROUP_EVENTS = ['group:member-joined', 'group:member-left', 'group:deleted'];

// An itinerary owns a list, and moving the trip between spaces moves that list with it.
const LIST_EVENTS = [
  'list:created', 'list:updated', 'list:deleted', 'lists:arranged',
  'task:created', 'task:updated', 'task:deleted',
  'itinerary:updated', 'itinerary:deleted',
];

// Groups and lists/tasks are shared app-wide; polls live in usePolls, on the one page that needs them.
function AppProvider({ children }) {
  const { user: authUser } = useAuth();
  const [currentUser, setCurrentUser] = useState({ id: null, name: '', email: '' });
  const userId = authUser?.id;
  const [personalSpace, setPersonalSpace] = useState(DEFAULT_PERSONAL_SPACE);
  // A returning user starts from the last load's responses; the fetches below replace them.
  const [cached] = useState(() => ({
    groups: (authUser && readCache('groups')) || [],
    ...((authUser && readCache('lists')) || { lists: [], tasks: [] }),
  }));
  const [groups, setGroups] = useState(() => cached.groups.map(adaptGroup));
  const [lists, setLists] = useState(() => cached.lists.map(adaptList));
  const [tasks, setTasks] = useState(() => cached.tasks.map(adaptTask));
  // Bumped once whenever a completion empties out today's assigned to-dos, so Confetti
  // (mounted once in AppShell) can react to the change without a dedicated provider.
  const [confettiKey, setConfettiKey] = useState(0);

  useEffect(() => {
    if (authUser) setCurrentUser({ id: authUser.id, name: authUser.name || authUser.email, email: authUser.email });
  }, [authUser]);

  const refreshGroups = useCallback(async () => {
    try {
      const raw = await groupsApi.list();
      writeCache('groups', raw);
      setGroups(raw.map(adaptGroup));
    } catch (err) {
      // The UI keeps the last known list; Sentry gets the error, since a socket-driven
      // refresh fails outside render where no error boundary can see it.
      captureError(err, 'refreshGroups');
    }
  }, []);

  // Load groups on login, and drop them on logout. Keyed on the id: the background session
  // confirm hands back a new user object for the same person, which needs no reload.
  useEffect(() => {
    if (userId) refreshGroups();
    else setGroups([]);
  }, [userId, refreshGroups]);
  useSocketEvents(GROUP_EVENTS, authUser ? refreshGroups : null);

  // There's no all-tasks endpoint, so tasks are gathered per visible list. Every mutation
  // refreshes twice (its own await + the socket echo), so results are ticketed to stop a
  // slower earlier refresh from overwriting a newer one.
  const latestRefresh = useRef(0);
  // Safety net so every user always has at least one personal list: if none exists after
  // load, create one client-side. Guarded so a failed create can't retry-loop within the
  // session, and the recursive refresh only ever recurses one level deep (the created
  // list satisfies the check next pass). The backend will also create this on register.
  const defaultListCreated = useRef(false);
  const refreshLists = useCallback(async () => {
    const ticket = latestRefresh.current + 1;
    latestRefresh.current = ticket;
    try {
      const rawLists = await listsApi.list();
      const adapted = rawLists.map(adaptList);
      if (ticket !== latestRefresh.current) return;
      const hasPersonalList = adapted.some((l) => l.groupId === null && !l.isSystem);
      if (!hasPersonalList && !defaultListCreated.current) {
        defaultListCreated.current = true;
        await listsApi.create({ name: 'My to dos', groupId: null });
        await refreshLists();
        return;
      }
      setLists(adapted);
      const perList = await Promise.all(adapted.map((l) => listsApi.tasks(l.id).catch(() => [])));
      if (ticket !== latestRefresh.current) return;
      writeCache('lists', { lists: rawLists, tasks: perList.flat() });
      setTasks(perList.flat().map(adaptTask));
    } catch (err) {
      // Same as refreshGroups: swallowed for the UI, reported to Sentry.
      captureError(err, 'refreshLists');
    }
  }, []);

  useEffect(() => {
    if (userId) {
      refreshLists();
      return;
    }
    setLists([]);
    setTasks([]);
  }, [userId, refreshLists]);
  useSocketEvents(LIST_EVENTS, authUser ? refreshLists : null);

  // A task's list is the only place its scope lives, so mutations look it up here.
  const listIdOf = useCallback((taskId) => tasks.find((t) => t.id === taskId)?.listId, [tasks]);

  // Confetti fires once when a completion is the LAST of today's assigned incomplete to-dos.
  // Checked against pre-update `tasks` (exactly one task changes per call), so there's no
  // need to diff before/after snapshots once refreshLists() resolves. `day` is the day being
  // ticked: a recurring to-do is only ever done for a day, never as a whole, and ticking a
  // missed day off the Overdue list says nothing about today.
  const checkDayComplete = useCallback((task, day) => {
    const today = new Date();
    if (!day || !isSameDay(day, today) || !isTaskOnDay(task, today)) return;
    // "Mine" = assigned to me, or any personal (non-group) to-do — those are always mine.
    const isMine = (t) => t.assignedToId === currentUser.id || t.groupId == null;
    if (!isMine(task)) return;
    const others = tasks.some((t) => (
      t.id !== task.id && isMine(t) && isTaskOnDay(t, today) && !isTaskDoneOnDay(t, today)
    ));
    if (!others) setConfettiKey((k) => k + 1);
  }, [tasks, currentUser]);

  const value = useMemo(() => ({
    currentUser,
    confettiKey,

    personalSpace,
    updatePersonalSpace(patch) {
      setPersonalSpace((prev) => ({ ...prev, ...patch }));
    },

    groups,
    refreshGroups,
    async addGroup({ name, colorKey }) {
      const created = await groupsApi.create(name, colorKey);
      await refreshGroups();
      return adaptGroup(created);
    },
    async joinGroup(code) {
      const joined = await groupsApi.join(code);
      await refreshGroups();
      return joined;
    },
    async updateGroup(groupId, patch) {
      if (patch.name !== undefined) await groupsApi.update(groupId, { name: patch.name });
      if (patch.colorKey !== undefined) await groupsApi.setColor(groupId, patch.colorKey);
      await refreshGroups();
    },
    async setMemberRole(groupId, memberId, role) {
      await groupsApi.setRole(groupId, memberId, role);
      await refreshGroups();
    },
    async removeMember(groupId, memberId) {
      await groupsApi.removeMember(groupId, memberId);
      await refreshGroups();
    },
    async leaveGroup(groupId) {
      try {
        await groupsApi.leave(groupId);
        // Losing access to the group drops its lists (and their tasks) — reload both.
        await Promise.all([refreshGroups(), refreshLists()]);
        return { ok: true };
      } catch (err) {
        if (err.status === 403) return { ok: false, reason: 'LAST_ADMIN' };
        throw err;
      }
    },
    async deleteGroup(groupId) {
      await groupsApi.remove(groupId);
      // Deleting the group cascade-deletes its lists and tasks — reload both.
      await Promise.all([refreshGroups(), refreshLists()]);
    },

    lists: [...lists, ...SYSTEM_LISTS],
    tasks,
    async addList({
      name, groupId, icon, color, showUnscheduledOnCalendar, isDefault,
    }) {
      const created = await listsApi.create({
        name,
        groupId: groupId || null,
        icon: icon || null,
        color: color || null,
        showUnscheduledOnCalendar: showUnscheduledOnCalendar ?? true,
        isDefault: isDefault ?? false,
      });
      await refreshLists();
      return adaptList(created);
    },
    // Scope is immutable, so only name/icon/color/calendar visibility/default are sent.
    async updateList(listId, {
      name, icon, color, showUnscheduledOnCalendar, isDefault,
    }) {
      await listsApi.update(listId, {
        name, icon: icon || null, color: color || null, showUnscheduledOnCalendar, isDefault,
      });
      await refreshLists();
    },
    async deleteList(listId) {
      await listsApi.remove(listId);
      await refreshLists();
    },
    // Reorder is a per-user overlay. Apply the new positions optimistically so the drop
    // feels instant, then persist; the socket echo re-syncs, and any error rolls back.
    async arrangeLists(orderedIds) {
      const snapshot = lists;
      const posById = new Map(orderedIds.map((id, i) => [id, i]));
      setLists((prev) => prev.map((l) => (posById.has(l.id) ? { ...l, position: posById.get(l.id) } : l)));
      try {
        await listsApi.arrange(orderedIds.map((id, i) => ({ listId: id, position: i })));
      } catch {
        setLists(snapshot);
      }
    },
    // A temp-id row renders instantly for a snappy quick-add; refreshLists() below fully
    // replaces `tasks` with server data once the real row exists, so the temp row is dropped
    // automatically (no manual swap/de-dupe). Attachments upload after creation, so a failed
    // upload is reported rather than thrown — throwing here would strand the created task.
    async addTask({ listId, attachments = [], ...fields }) {
      const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const optimisticTask = adaptTask({
        ...fields, id: tempId, listId, createdById: currentUser.id,
      });
      setTasks((prev) => [...prev, optimisticTask]);
      try {
        const created = await listsApi.createTask(listId, toBeTask(fields));
        let attachmentError = null;
        if (attachments.length) {
          try {
            await attachmentsApi.sync(created.id, attachments, []);
          } catch (err) {
            attachmentError = err.message || 'Attachments failed to upload';
          }
        }
        await refreshLists();
        return { task: adaptTask(created), attachmentError };
      } catch (err) {
        setTasks((prev) => prev.filter((t) => t.id !== tempId));
        throw err;
      }
    },
    async updateTask(taskId, { attachments, ...patch }) {
      const task = tasks.find((t) => t.id === taskId);
      if (!task) return;
      // checkDayComplete takes the day being completed, not the new status — a status string
      // reached isSameDay and threw. Only a todo -> done edit can finish off a day.
      if (patch.status === 'done' && task.status !== 'done') {
        checkDayComplete(task, getTaskDay(task) ?? new Date());
      }
      try {
        if (Object.keys(patch).length) await listsApi.updateTask(task.listId, taskId, toBeTask(patch));
        if (attachments) await attachmentsApi.sync(taskId, attachments, task.attachments);
      } finally {
        await refreshLists(); // a partial write must not leave stale attachments behind for a retry
      }
    },
    // Removes one day from a repeating to-do. The series keeps recurring; only that date
    // stops. Deleting the series itself is a separate, list-only action.
    async skipTaskDay(taskId, day) {
      const task = tasks.find((t) => t.id === taskId);
      if (!task || !day) return;
      await listsApi.updateTask(task.listId, task.id, { skipDate: noonOf(day).toISOString() });
      await refreshLists();
    },
    async deleteTask(taskId) {
      const listId = listIdOf(taskId);
      if (!listId) return;
      await listsApi.removeTask(listId, taskId);
      await refreshLists();
    },
    // Ticks a to-do off for one day. A recurring series marks that day's occurrence only, so it
    // keeps recurring; anything else flips its own status and `day` is ignored. `day` defaults
    // to whichever day a bare tick means for the series (today, or the day Overdue is showing).
    // The date is sent at midday and the server snaps it to the real occurrence — the client
    // can't reproduce the expansion's time-of-day across timezones.
    async toggleTask(taskId, day) {
      const task = tasks.find((t) => t.id === taskId);
      if (!task) return;
      const occurrenceDay = task.recurrenceRule ? (day ?? tickDayFor(task)) : null;
      if (task.recurrenceRule && !occurrenceDay) return;
      const wasDone = occurrenceDay ? isTaskDoneOnDay(task, occurrenceDay) : task.status === 'done';
      if (!wasDone) checkDayComplete(task, occurrenceDay ?? getTaskDay(task) ?? new Date());
      await listsApi.updateTask(task.listId, task.id, occurrenceDay
        ? { occurrenceDate: noonOf(occurrenceDay).toISOString() }
        : { status: wasDone ? 'TODO' : 'DONE' });
      await refreshLists();
    },

  }), [
    currentUser, personalSpace, groups, lists, tasks, confettiKey,
    refreshGroups, refreshLists, listIdOf, checkDayComplete,
  ]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export default AppProvider;
