import { useCallback, useMemo, useState } from 'react';
import { CalendarIcon, ListsIcon, PlusIcon } from '../components/layout/icons';
import CalendarViewSwitcher from '../components/calendar/CalendarViewSwitcher';
import CalendarContentToggle from '../components/calendar/CalendarContentToggle';
import ToggleChips from '../components/calendar/ToggleChips';
import CalendarMonthly from '../components/calendar/CalendarMonthly';
import CalendarWeekly from '../components/calendar/CalendarWeekly';
import CalendarDaily from '../components/calendar/CalendarDaily';
import UnscheduledPanel from '../components/calendar/UnscheduledPanel';
import DayTodoPanel from '../components/calendar/DayTodoPanel';
import WeekTodosView from '../components/calendar/WeekTodosView';
import PlanItemModal from '../components/items/PlanItemModal';
import MonthDayPanel from '../components/calendar/MonthDayPanel';
import useAppData from '../hooks/useAppData';
import usePlanItems from '../hooks/usePlanItems';
import useLocalStorageState from '../hooks/useLocalStorageState';
import useLocalStorageSet from '../hooks/useLocalStorageSet';
import useCalendarItems from '../hooks/useCalendarItems';
import useResizableSplit from '../hooks/useResizableSplit';
import useMediaQuery from '../hooks/useMediaQuery';
import useDayChange from '../hooks/useDayChange';
import { MOBILE_QUERY } from '../constants/breakpoints';
import {
  getListColorKey, getOverdueDay, getTaskColorKey, getTaskIconKey, getTaskDay,
  isItemRecurring, isTaskOnDay, isTaskTimed, isTaskOverdue,
} from '../utils/tasks';
import {
  addDays, addMonths, startOfDay, getMonthGrid, getWeekDays,
  formatDateShort, formatFullDate, formatMonthYear, formatWeekRange,
} from '../utils/date';
import { getDefaultListId } from '../utils/lists';
import useDocumentTitle from '../hooks/useDocumentTitle';

const DAY_MS = 86400000;
// Older stored values migrate to the two current modes: anything grid-based → 'calendar'.
const LEGACY_CONTENT_FILTER = { all: 'calendar', events: 'calendar', tasks: 'todos' };
const TODO_WEEKS_PER_LOAD = 4;

function CalendarPage() {
  useDocumentTitle('Calendar');
  const {
    groups, lists, tasks, currentUser, personalSpace, toggleTask, refreshLists,
  } = useAppData();
  const {
    saveItem, deleteItem, skipOccurrence, moveItem, toggleStatus, arrangeItems,
  } = usePlanItems();
  const [view, setView] = useLocalStorageState('calendar-view', 'month');
  const [contentFilterRaw, setContentFilter] = useLocalStorageState('calendar-content-filter', 'calendar');
  const contentFilter = LEGACY_CONTENT_FILTER[contentFilterRaw] ?? contentFilterRaw;
  const [onlyMine, setOnlyMine] = useLocalStorageState('calendar-only-mine', false);
  const [showCompleted, setShowCompleted] = useLocalStorageState('calendar-show-completed', true);
  const [showUnscheduledTray, setShowUnscheduledTray] = useLocalStorageState('calendar-show-unscheduled', true);
  // Deliberately not persisted: opening the calendar always lands on today, whatever day was
  // last browsed. Only the view mode is remembered.
  const [focusDate, setFocusDate] = useState(() => new Date());
  // Todos mode lists this many weeks from the focused day, growing as the list scrolls.
  const [todoWeeks, setTodoWeeks] = useState(TODO_WEEKS_PER_LOAD);
  const [hiddenGroupIds, setHiddenGroupIds] = useLocalStorageSet('calendar-hidden-groups');
  const [hiddenListIds, setHiddenListIds] = useLocalStorageSet('calendar-hidden-lists');
  // null | { mode:'new', seed, defaultOrigin } | { mode:'edit', item, occurrenceDay? }
  const [planItemModal, setPlanItemModal] = useState(null);
  const dayPanel = useResizableSplit('calendar-day-panel-width', 384);
  const isMobile = useMediaQuery(MOBILE_QUERY);
  // Which day the phone's month panel is describing. Starts on the focused day so the
  // panel is never empty on arrival.
  const [selectedDay, setSelectedDay] = useState(() => new Date());

  // A tab left open overnight comes back on today, like a fresh load would.
  useDayChange((today) => {
    setFocusDate(today);
    setSelectedDay(today);
  });

  const isTodoList = view === 'week' && contentFilter === 'todos';
  const loadMoreTodoWeeks = useCallback(() => setTodoWeeks((n) => n + TODO_WEEKS_PER_LOAD), []);

  const range = useMemo(() => {
    let days;
    if (isTodoList) days = [focusDate, addDays(focusDate, todoWeeks * 7 - 1)];
    else if (view === 'month') days = getMonthGrid(focusDate);
    else if (view === 'week') days = getWeekDays(focusDate);
    else days = [focusDate];
    const start = startOfDay(days[0]);
    const end = new Date(startOfDay(days[days.length - 1]).getTime() + DAY_MS);
    return { startISO: start.toISOString(), endISO: end.toISOString() };
  }, [view, focusDate, isTodoList, todoWeeks]);

  const { items, refetch } = useCalendarItems(range.startISO, range.endISO);

  const groupOptions = useMemo(() => [{ id: null, ...personalSpace }, ...groups], [groups, personalSpace]);
  const activeGroupIds = useMemo(
    () => new Set(groupOptions.filter((g) => !hiddenGroupIds.has(g.id)).map((g) => g.id)),
    [groupOptions, hiddenGroupIds],
  );

  // Which lists have at least one scheduled item in the currently-fetched range — computed off
  // the raw `items` (not baseVisibleItems) so a list's own hidden state can't hide it from itself.
  // Scheduled items always show on the calendar, so no per-list opt-out applies here.
  const scheduledListIds = useMemo(() => new Set(items
    .filter((item) => item.listId)
    .map((item) => item.listId)),
  [items]);

  // Which lists have at least one unscheduled to-do that's allowed to surface on the calendar
  // (the list hasn't opted out via `showUnscheduledOnCalendar: false`). Independent of the
  // page-level "Show unscheduled to-dos" toggle — that only controls tray/panel visibility.
  const listsWithShownUnscheduled = useMemo(() => new Set(tasks
    .filter((task) => task.listId && getTaskDay(task) == null)
    .filter((task) => {
      const list = lists.find((l) => l.id === task.listId);
      return !(list && list.showUnscheduledOnCalendar === false);
    })
    .map((task) => task.listId)),
  [tasks, lists]);

  // A list chip appears only if it has something to show in the current view: scheduled items
  // in range, or shown unscheduled to-dos. Not affected by `showUnscheduledTray`.
  const listOptions = useMemo(() => lists
    .filter((l) => !l.isSystem)
    // Hide a list once its owning group is unselected — no point offering to toggle it alone.
    .filter((l) => !hiddenGroupIds.has(l.groupId ?? null))
    .filter((l) => scheduledListIds.has(l.id) || listsWithShownUnscheduled.has(l.id))
    .map((l) => ({ ...l, colorKey: getListColorKey(l, groups, personalSpace) })),
  [lists, groups, personalSpace, hiddenGroupIds, scheduledListIds, listsWithShownUnscheduled]);
  const activeListIds = useMemo(
    () => new Set(listOptions.filter((l) => !hiddenListIds.has(l.id)).map((l) => l.id)),
    [listOptions, hiddenListIds],
  );

  // A to-do's group lives on its list (to-do rows carry no groupId of their own); events
  // carry their own. Used so the group toggle catches list-backed to-dos everywhere.
  const groupIdOf = useCallback((item) => (
    item.origin === 'task' && item.listId
      ? (lists.find((l) => l.id === item.listId)?.groupId ?? null)
      : (item.groupId ?? null)
  ), [lists]);

  // Grid items shared by month/week/day: events + scheduled to-dos together (the split between
  // 'Both' and 'Calendar' modes is only about which side panels render, not what's on the grid).
  const baseVisibleItems = useMemo(() => items
    .filter((item) => {
      // Filter on what's explicitly hidden: items load independently of groups/lists,
      // so anything not yet known must stay visible rather than blink out.
      if (hiddenGroupIds.has(groupIdOf(item))) return false;
      if (item.listId && hiddenListIds.has(item.listId)) return false;
      if (!showCompleted && item.status === 'done') return false;
      if (onlyMine && item.assignedToId && item.assignedToId !== currentUser.id) return false;
      return true;
    })
    // List color wins when the item's list has one set; otherwise falls back to group color
    // (bare events, with no list, always take this path).
    .map((item) => ({ ...item, colorKey: getTaskColorKey(item, lists, groups, personalSpace) })),
  [items, lists, groups, personalSpace, hiddenGroupIds, hiddenListIds, onlyMine, showCompleted, currentUser, groupIdOf]);

  // Today's to-dos for the day-view panel: date-only (no time) to-dos due today. Timed to-dos
  // render on the day timeline instead (see CalendarDaily), so they're excluded here.
  const todayTasks = useMemo(
    () => baseVisibleItems.filter(
      (item) => item.origin === 'task' && isTaskOnDay(item, focusDate) && !isTaskTimed(item),
    ),
    [baseVisibleItems, focusDate],
  );

  // Group/list/assignee visibility shared by every range-independent to-do bucket below
  // (overdue, scheduled, unscheduled) — done-ness and list-level opt-outs differ per bucket.
  const isTaskVisible = useCallback((task) => {
    if (hiddenGroupIds.has(groupIdOf(task))) return false;
    if (task.listId && hiddenListIds.has(task.listId)) return false;
    if (onlyMine && task.assignedToId && task.assignedToId !== currentUser.id) return false;
    return true;
  }, [hiddenGroupIds, hiddenListIds, onlyMine, currentUser, groupIdOf]);

  const decorateTask = useCallback((task) => ({
    ...task,
    colorKey: getTaskColorKey(task, lists, groups, personalSpace),
    icon: getTaskIconKey(task, lists),
  }), [lists, groups, personalSpace]);

  // To-dos with no date at all never appear in `items` (the calendar only fetches within a
  // date range), so they're read straight from useAppData and filtered the same way as above.
  const unscheduledTasks = useMemo(() => tasks
    .filter((task) => getTaskDay(task) == null)
    .filter((task) => {
      if (!showCompleted && task.status === 'done') return false;
      if (!isTaskVisible(task)) return false;
      // A list can hide its unscheduled to-dos from the calendar.
      const list = task.listId ? lists.find((l) => l.id === task.listId) : null;
      if (list && list.showUnscheduledOnCalendar === false) return false;
      return true;
    })
    .map(decorateTask),
  [tasks, lists, isTaskVisible, showCompleted, decorateTask]);

  // Past-due, incomplete to-dos surfaced above Today in the day panel (and above Scheduled in
  // Todos-list mode). Read from all tasks (they may be due before the fetched range).
  // These are whole series, not calendar occurrences, so each row is told the day it missed —
  // the same day ticking it off applies to, so the checkbox and the write can't disagree.
  const overdueTasks = useMemo(() => tasks
    .filter((task) => isTaskOverdue(task) && isTaskVisible(task))
    .map((task) => {
      const missedDay = getOverdueDay(task);
      return { ...decorateTask(task), shownDay: missedDay, missedDay };
    }),
  [tasks, isTaskVisible, decorateTask]);

  // Falls back to a raw (unscheduled) task when dragging it in from UnscheduledPanel, since
  // those rows carry the real task id rather than a calendar occurrence id.
  function itemById(id) {
    const found = items.find((it) => it.id === id);
    if (found) return found;
    const task = tasks.find((t) => t.id === id);
    return task ? { origin: 'task', id: task.id, sourceId: task.id } : null;
  }
  // Calendar occurrences of to-dos are lightweight; the real row carries subtasks/attachments.
  const taskOf = (item) => tasks.find((t) => t.id === item.sourceId);

  const toggleIn = (setHidden) => (id) => setHidden((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const toggleGroup = toggleIn(setHiddenGroupIds);
  const toggleList = toggleIn(setHiddenListIds);

  function handlePrev() {
    if (view === 'month') setFocusDate((d) => addMonths(d, -1));
    else if (view === 'week') setFocusDate((d) => addDays(d, -7));
    else setFocusDate((d) => addDays(d, -1));
  }

  function handleNext() {
    if (view === 'month') setFocusDate((d) => addMonths(d, 1));
    else if (view === 'week') setFocusDate((d) => addDays(d, 7));
    else setFocusDate((d) => addDays(d, 1));
  }

  // On a phone the month grid only shows dots, so tapping a day fills the panel below it
  // rather than leaving the month outright. Desktop keeps jumping straight to Day view.
  function handleSelectDay(day) {
    if (isMobile && view === 'month') {
      setSelectedDay(day);
      return;
    }
    setFocusDate(day);
    setView('day');
  }

  async function toggleItemStatus(id) {
    const item = itemById(id);
    if (!item) return;
    try {
      await toggleStatus(item);
      refetch();
    } catch { /* ignore */ }
  }

  // An Overdue row stands for the day that was missed, not today — a recurring to-do has to
  // tick that occurrence off, or the row it's shown in could never be cleared.
  async function toggleOverdueTask(id) {
    const task = tasks.find((t) => t.id === id);
    if (!task) return;
    try {
      await toggleTask(id, getOverdueDay(task));
      refetch();
    } catch { /* ignore */ }
  }

  // The modal edits the series row, which says nothing about which day was clicked — so that
  // travels alongside it, as the day "Remove this day" takes out.
  function openTask(task, occurrenceDay) {
    if (task) setPlanItemModal({ mode: 'edit', item: task, occurrenceDay });
  }

  function openItem(item) {
    if (item.origin === 'event') {
      setPlanItemModal({ mode: 'edit', item });
      return;
    }
    openTask(taskOf(item), isItemRecurring(item) ? getTaskDay(item) : null);
  }

  // Rows sourced straight from `tasks` (overdue/unscheduled buckets) carry the real task id
  // rather than a calendar-occurrence id. A repeating one stands for the day it missed.
  const openTaskById = (row) => openTask(taskOf({ sourceId: row.id }), row.recurrenceRule ? row.missedDay : null);

  // Clicking an empty slot makes a to-do in the default list, timed to that slot — the modal's
  // list select still offers "No list" to turn it into a bare event, as the Add event button does.
  function createItemAt(day, hour, minute = 0) {
    const start = new Date(day);
    start.setHours(hour, minute, 0, 0);
    setPlanItemModal({
      mode: 'new',
      defaultOrigin: 'task',
      seed: { scheduledStart: start, scheduledEnd: new Date(start.getTime() + 60 * 60000) },
    });
  }

  async function handleMoveItem(id, {
    day, hour, minute = 0, timed,
  }) {
    const item = itemById(id);
    if (!item) return;
    try {
      await moveItem(item, {
        day, hour, minute, timed,
      });
      refetch();
    } catch { /* ignore */ }
  }

  // Todos list drop: move the to-do to `day` first if it came from elsewhere (keeping any time),
  // then save that day's new order. The view shows the result until this settles. A null day
  // orders Unscheduled, which reads its positions off the lists rather than the calendar.
  async function handleArrangeTodo(item, day, orderedItems, moving) {
    try {
      if (moving) await moveItem(itemById(item.id) ?? item, { day, timed: false });
      await arrangeItems(orderedItems);
    } catch { /* ignore */ }
    await (day ? refetch() : refreshLists());
  }

  // Todos list add box: a new to-do on `day` in the default list; the view then places it.
  // Unscheduled (null day) uses the list of the row it was typed below, when writable.
  async function handleCreateTodo(day, title, rowListId) {
    const rowList = lists.find((l) => l.id === rowListId && !l.isSystem);
    const { item } = await saveItem(null, {
      origin: 'task',
      listId: day ? newTodoListId : (rowList?.id ?? unscheduledListId),
      title,
      dueDate: day ? startOfDay(day) : null,
    });
    return item.id;
  }

  async function handleRenameTodo(item, title) {
    try {
      await saveItem(item, { title });
    } catch { /* ignore */ }
    refetch();
  }

  // The modal autosaves per-field and tracks its own created-item state, so it passes back
  // whichever item it's currently backed by (null until first save) rather than us tracking it.
  async function handleItemSubmit(payload, currentItem) {
    const result = await saveItem(currentItem, payload);
    // eslint-disable-next-line no-alert
    if (result.attachmentError) window.alert(`To-do created, but its files didn't upload: ${result.attachmentError}`);
    refetch();
    return result;
  }

  async function handleItemDelete(item) {
    await deleteItem(item);
    setPlanItemModal(null);
    refetch();
  }

  async function handleSkipOccurrence(item, day) {
    await skipOccurrence(item, day);
    setPlanItemModal(null);
    refetch();
  }

  // Shifts a single item forward one day, keeping its clock time (if any). Callers must
  // guard recurring items — a single-occurrence shift would otherwise rewrite the whole series.
  async function handlePushToTomorrow(item) {
    if (isTaskTimed(item)) {
      const nextDay = addDays(item.scheduledStart, 1);
      await moveItem(item, {
        day: nextDay,
        hour: item.scheduledStart.getHours(),
        minute: item.scheduledStart.getMinutes(),
        timed: true,
      });
    } else {
      const currentDay = getTaskDay(item) ?? new Date();
      await saveItem(item, { dueDate: addDays(currentDay, 1) });
    }
    setPlanItemModal(null);
    refetch();
  }

  // Calendar-chip counterpart of handlePushToTomorrow: chips only carry an occurrence id
  // (see itemById), so resolve it first — TaskChip itself disables the button for recurring items.
  async function handleChipPushToTomorrow(id) {
    const item = itemById(id);
    if (!item) return;
    await handlePushToTomorrow(item);
  }

  const newTodoListId = getDefaultListId(lists);
  // Unscheduled to-dos only show from lists that keep them on the calendar.
  const unscheduledListId = getDefaultListId(lists.filter((l) => l.showUnscheduledOnCalendar !== false));

  function openNewTodo() {
    setPlanItemModal({ mode: 'new', defaultOrigin: 'task', seed: { dueDate: focusDate } });
  }

  let label;
  if (isTodoList) label = `From ${formatDateShort(focusDate)}`;
  else if (view === 'month') label = formatMonthYear(focusDate);
  else if (view === 'week') label = formatWeekRange(getWeekDays(focusDate));
  else label = formatFullDate(focusDate);

  // Week Calendar mode shows the tray beside the grid; Todos mode always has its own side panel.
  // Day view has its own "Unscheduled" section inside DayTodoPanel (also gated on showUnscheduledTray).
  const showUnscheduledTrayPanel = showUnscheduledTray && view === 'week' && !isTodoList;

  const dailyView = (
    <CalendarDaily
      focusDate={focusDate}
      tasks={baseVisibleItems}
      onToggleTask={toggleItemStatus}
      onOpenTask={openItem}
      onCreateTask={createItemAt}
      onMoveTask={handleMoveItem}
      onPushToTomorrow={handleChipPushToTomorrow}
    />
  );
  const unscheduledPanel = (
    <UnscheduledPanel
      tasks={unscheduledTasks}
      lists={lists}
      onToggle={toggleItemStatus}
      onOpen={openTaskById}
    />
  );
  const weekTodosView = (
    <WeekTodosView
      focusDate={focusDate}
      weekCount={todoWeeks}
      tasks={baseVisibleItems}
      unscheduledTasks={unscheduledTasks}
      overdueTasks={overdueTasks}
      lists={lists}
      onToggle={toggleItemStatus}
      onToggleOverdue={toggleOverdueTask}
      onOpen={openItem}
      onOpenUnscheduled={openTaskById}
      onLoadMore={loadMoreTodoWeeks}
      onRename={handleRenameTodo}
      onArrange={handleArrangeTodo}
      onCreate={newTodoListId ? handleCreateTodo : undefined}
      canAddUnscheduled={!!unscheduledListId}
    />
  );

  return (
    <section className="page">
      <div className="page__header">
        <span className="page__badge page__badge--coral">
          <CalendarIcon />
        </span>
        <h1 className="page__title">Calendar</h1>
      </div>

      <ToggleChips items={groupOptions} activeIds={activeGroupIds} onToggle={toggleGroup} />

      {listOptions.length > 0 && (
        <ToggleChips items={listOptions} activeIds={activeListIds} onToggle={toggleList} />
      )}

      <div className="calendar-toolbar">
        <button type="button" className="calendar-toolbar__nav" onClick={handlePrev} aria-label="Previous">‹</button>
        <div className="calendar-toolbar__label-group">
          <span className="calendar-toolbar__label">{label}</span>
          <button type="button" className="calendar-toolbar__today" onClick={() => setFocusDate(new Date())}>
            Today
          </button>
        </div>
        <button type="button" className="calendar-toolbar__nav" onClick={handleNext} aria-label="Next">›</button>
      </div>

      <div className="calendar-filters">
        <CalendarViewSwitcher view={view} onChange={setView} />
        {view === 'week' && <CalendarContentToggle value={contentFilter} onChange={setContentFilter} />}
        <button
          type="button"
          className={`filter-toggle${onlyMine ? ' filter-toggle--active' : ''}`}
          onClick={() => setOnlyMine((prev) => !prev)}
          aria-pressed={onlyMine}
        >
          Only my tasks
        </button>
        <button
          type="button"
          className={`filter-toggle${showCompleted ? ' filter-toggle--active' : ''}`}
          onClick={() => setShowCompleted((prev) => !prev)}
          aria-pressed={showCompleted}
        >
          {showCompleted ? 'Hide completed' : 'Show completed'}
        </button>
        {view !== 'month' && !isTodoList && (
          <button
            type="button"
            className={`filter-toggle${showUnscheduledTray ? ' filter-toggle--active' : ''}`}
            onClick={() => setShowUnscheduledTray((prev) => !prev)}
            aria-pressed={showUnscheduledTray}
          >
            {showUnscheduledTray ? 'Hide unscheduled to-dos' : 'Show unscheduled to-dos'}
          </button>
        )}
      </div>

      <div className="calendar-view">
        {view !== 'month' && (
          <button type="button" className="filter-toggle calendar-view__add-todo" onClick={openNewTodo}>
            + Add to-do
          </button>
        )}
        {view === 'month' && (
          <>
            <CalendarMonthly
              focusDate={focusDate}
              tasks={baseVisibleItems}
              selectedDay={isMobile ? selectedDay : null}
              onSelectDay={handleSelectDay}
            />
            {isMobile && (
              <MonthDayPanel
                day={selectedDay}
                tasks={baseVisibleItems.filter((it) => isTaskOnDay(it, selectedDay))}
                lists={lists}
                onToggle={toggleItemStatus}
                onOpen={openItem}
                onOpenDay={() => { setFocusDate(selectedDay); setView('day'); }}
              />
            )}
          </>
        )}
        {view === 'week' && (
          isTodoList ? weekTodosView : (
            <div className={showUnscheduledTrayPanel ? 'calendar-side-split' : undefined}>
              <CalendarWeekly
                focusDate={focusDate}
                tasks={baseVisibleItems}
                onSelectDay={handleSelectDay}
                onToggleTask={toggleItemStatus}
                onOpenTask={openItem}
                onCreateTask={createItemAt}
                onMoveTask={handleMoveItem}
                onPushToTomorrow={handleChipPushToTomorrow}
              />
              {showUnscheduledTrayPanel && unscheduledPanel}
            </div>
          )
        )}
        {view === 'day' && (
          <div
            className="calendar-day-split"
            ref={dayPanel.containerRef}
            style={{ '--day-panel-width': `${dayPanel.width}px` }}
          >
            {dailyView}
            <button
              type="button"
              className="calendar-day-split__resizer"
              onMouseDown={dayPanel.startResize}
              aria-label="Resize to-do panel"
            />
            <DayTodoPanel
              overdueTasks={overdueTasks}
              todayTasks={todayTasks}
              unscheduledTasks={unscheduledTasks}
              lists={lists}
              onToggle={toggleItemStatus}
              onToggleOverdue={toggleOverdueTask}
              onOpenOverdue={openTaskById}
              onOpenToday={openItem}
              onOpenUnscheduled={openTaskById}
              showUnscheduled={showUnscheduledTray}
            />
          </div>
        )}
      </div>

      <button
        type="button"
        className="floating-action-button floating-action-button--secondary"
        onClick={openNewTodo}
        aria-label="Add to-do"
        data-tooltip="Add to-do"
      >
        <ListsIcon />
      </button>

      <button
        type="button"
        className="floating-action-button"
        onClick={() => {
          const start = new Date(focusDate);
          start.setHours(9, 0, 0, 0);
          setPlanItemModal({
            mode: 'new',
            defaultOrigin: 'event',
            seed: { scheduledStart: start, scheduledEnd: new Date(start.getTime() + 60 * 60000) },
          });
        }}
        aria-label="Add event"
        data-tooltip="Add event"
      >
        <PlusIcon />
      </button>

      {planItemModal && (
        <PlanItemModal
          lists={lists}
          groups={groups}
          personalSpace={personalSpace}
          defaultOrigin={planItemModal.mode === 'new' ? planItemModal.defaultOrigin : undefined}
          defaultSchedule={planItemModal.mode === 'new' ? planItemModal.seed : null}
          item={planItemModal.mode === 'edit' ? planItemModal.item : null}
          occurrenceDay={planItemModal.occurrenceDay}
          onClose={() => setPlanItemModal(null)}
          onSave={handleItemSubmit}
          onDelete={handleItemDelete}
          onSkipOccurrence={handleSkipOccurrence}
        />
      )}
    </section>
  );
}

export default CalendarPage;
