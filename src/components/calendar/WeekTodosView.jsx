import { useEffect, useRef, useState } from 'react';
import {
  addDays, formatDayShort, isSameDay, isToday, startOfDay,
} from '../../utils/date';
import { getTaskDay, isTaskOnDay, isTaskTimed } from '../../utils/tasks';
import TaskRow from '../lists/TaskRow';
import UnscheduledPanel from './UnscheduledPanel';
import TodoQuickAdd from './TodoQuickAdd';

const minutesOf = (d) => d.getHours() * 60 + d.getMinutes();

// The viewer's saved order (`rank`) wins, timed or not. Unplaced to-dos follow: timed ones
// by time of day, then the rest.
function sortDay(todos, rank) {
  const placed = (t) => rank(t) != null && rank(t) !== -1;
  return [...todos].sort((a, b) => {
    if (placed(a) && placed(b)) return rank(a) - rank(b);
    if (placed(a) !== placed(b)) return placed(a) ? -1 : 1;
    const at = isTaskTimed(a);
    const bt = isTaskTimed(b);
    if (at && bt) return minutesOf(a.scheduledStart) - minutesOf(b.scheduledStart);
    if (at !== bt) return at ? -1 : 1;
    return 0;
  });
}

// Index a drop at clientY lands on: before the first row whose middle is below the pointer.
function dropIndexAt(section, clientY) {
  const rows = [...section.querySelectorAll('.task-row:not(.task-row--draft)')];
  const i = rows.findIndex((row) => {
    const { top, height } = row.getBoundingClientRect();
    return clientY < top + height / 2;
  });
  return i === -1 ? rows.length : i;
}

const dayTodos = (tasks, day) => sortDay(
  tasks.filter((t) => t.origin === 'task' && isTaskOnDay(t, day)),
  (t) => t.position,
);
const byPosition = (tasks) => sortDay(tasks, (t) => t.position);
const sourceIdOf = (t) => t.sourceId ?? t.id;
const UNSCHEDULED = 'unscheduled';

// Overdue to-dos grouped onto the days they missed, oldest first, for days before `start`.
function pastDays(overdueTasks, start) {
  const byDay = new Map();
  overdueTasks.forEach((task) => {
    if (!task.shownDay || startOfDay(task.shownDay) >= start) return;
    const day = startOfDay(task.shownDay);
    const entry = byDay.get(day.toDateString()) ?? { day, todos: [] };
    entry.todos.push(task);
    byDay.set(day.toDateString(), entry);
  });
  return [...byDay.values()].sort((a, b) => a.day - b.day);
}

// Days stacked vertically from the focused day, `weekCount` weeks long; scrolling the sentinel
// into view asks for more. Past days still holding undone to-dos sit above, taking no adds or
// drops. Rows can be renamed in place, reordered within a day, dragged to another day, or
// dragged in from the unscheduled panel alongside. Each day (and Unscheduled) ends in an add
// box, and Enter after a rename opens one right below that row.
function WeekTodosView({
  focusDate, weekCount, tasks, unscheduledTasks, overdueTasks = [], lists,
  onToggle, onToggleOverdue, onOpen, onOpenUnscheduled, onLoadMore, onRename, onArrange, onCreate,
  canAddUnscheduled = false,
}) {
  const sentinelRef = useRef(null);
  const [dropAt, setDropAt] = useState(null); // { dayKey, index } while dragging over a day
  // An arrangement in flight, shown until its save settles: { item, dayKey, ids }.
  const [pending, setPending] = useState(null);
  const [draft, setDraft] = useState(null); // { dayKey, afterId, listId }: the add box below a renamed row
  const latestTasks = useRef(tasks);
  const latestUnscheduled = useRef(unscheduledTasks);
  const queue = useRef(Promise.resolve());
  const chain = useRef(new Map()); // sourceId → the to-do added right below it
  const start = startOfDay(focusDate);
  const days = Array.from({ length: weekCount * 7 }, (_, i) => addDays(start, i));

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || !sentinelRef.current) return undefined;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) onLoadMore();
    });
    observer.observe(sentinelRef.current);
    return () => observer.disconnect();
  }, [onLoadMore]);
  useEffect(() => { latestTasks.current = tasks; }, [tasks]);
  useEffect(() => { latestUnscheduled.current = unscheduledTasks; }, [unscheduledTasks]);
  const looseTodos = byPosition(unscheduledTasks);
  const canAddLoose = !!onCreate && canAddUnscheduled;

  function todosFor(day) {
    const dayKey = day.toDateString();
    if (pending?.dayKey !== dayKey) return dayTodos(tasks, day);
    const todos = tasks.filter((t) => t.origin === 'task' && isTaskOnDay(t, day) && t.id !== pending.item.id);
    return sortDay([...todos, pending.item], (t) => pending.ids.indexOf(t.id));
  }

  const resolveAfter = (id) => (chain.current.has(id) ? resolveAfter(chain.current.get(id)) : id);

  // Creates run one at a time, each placed after the row it was typed below (or at the section's
  // end), reading its order only once the earlier ones have landed so quick Enters keep their order.
  // A null day is Unscheduled; `listId` is the list of the row it was typed below.
  function addTodo(day, title, afterId = null, listId = undefined) {
    const step = queue.current.then(async () => {
      const id = await (day ? onCreate(day, title) : onCreate(null, title, listId));
      const current = day ? dayTodos(latestTasks.current, day) : byPosition(latestUnscheduled.current);
      const ids = current.map(sourceIdOf).filter((x) => x !== id);
      const after = afterId && resolveAfter(afterId);
      ids.splice(ids.includes(after) ? ids.indexOf(after) + 1 : ids.length, 0, id);
      if (after) chain.current.set(after, id);
      const item = { origin: 'task', sourceId: id };
      await onArrange(item, day, ids.map((sourceId) => ({ origin: 'task', sourceId })), false);
    });
    queue.current = step.catch(() => {});
    return step;
  }

  // The draft box sits below the newest to-do typed into it that has shown up so far.
  function draftAnchor(dayKey, todos) {
    if (draft?.dayKey !== dayKey) return null;
    const shown = new Set(todos.map((t) => t.sourceId));
    let at = draft.afterId;
    while (shown.has(chain.current.get(at))) at = chain.current.get(at);
    return at;
  }

  function openDraft(dayKey, task) {
    chain.current.clear();
    setDraft({ dayKey, afterId: sourceIdOf(task), listId: task.listId });
  }

  const draftBox = (onSubmit) => (
    <TodoQuickAdd key="draft" asRow autoFocus onSubmit={onSubmit} onCancel={() => setDraft(null)} />
  );
  const looseAnchor = draftAnchor(UNSCHEDULED, looseTodos.map((t) => ({ sourceId: sourceIdOf(t) })));

  async function handleDrop(e, day, current) {
    e.preventDefault();
    setDropAt(null);
    const id = e.dataTransfer.getData('text/plain');
    const item = [tasks, unscheduledTasks, overdueTasks].map((list) => list.find((t) => t.id === id)).find(Boolean);
    if (!item) return;
    const moving = !getTaskDay(item) || !isSameDay(getTaskDay(item), day);
    // Moving one day of a repeating to-do would drag its whole series along.
    if (moving && (item.isRecurring || item.recurrenceRule)) return;
    const index = dropIndexAt(e.currentTarget, e.clientY);
    const from = current.findIndex((t) => t.id === id);
    const rest = current.filter((t) => t.id !== id);
    rest.splice(from !== -1 && from < index ? index - 1 : index, 0, item);
    const ids = rest.map((t) => t.id);
    setPending({ item, dayKey: day.toDateString(), ids });
    try {
      await onArrange(item, day, sortDay(rest, (t) => ids.indexOf(t.id)), moving);
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="week-todos calendar-side-split">
      <div className="week-todos__days">
        {pastDays(overdueTasks, start).map(({ day, todos }) => (
          <section key={day.toDateString()} className="week-todos__day week-todos__day--past">
            <h3 className="week-todos__head">{formatDayShort(day)}</h3>
            {byPosition(todos).map((t) => (
              <TaskRow
                key={t.id}
                task={t}
                lists={lists}
                day={day}
                onToggle={onToggleOverdue}
                onClick={onOpenUnscheduled}
                onRename={onRename}
                draggable
                plain
              />
            ))}
          </section>
        ))}
        {days.map((day) => {
          const dayKey = day.toDateString();
          const todos = todosFor(day);
          const lineAt = dropAt?.dayKey === dayKey ? dropAt.index : null;
          const anchor = draftAnchor(dayKey, todos);
          return (
            <section
              key={dayKey}
              className={`week-todos__day${isToday(day) ? ' week-todos__day--today' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                const index = dropIndexAt(e.currentTarget, e.clientY);
                if (lineAt !== index) setDropAt({ dayKey, index });
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget)) setDropAt(null);
              }}
              onDrop={(e) => handleDrop(e, day, todos)}
            >
              <h3 className="week-todos__head">{formatDayShort(day)}</h3>
              {!onCreate && todos.length === 0 && lineAt == null && <p className="week-todos__empty">—</p>}
              {/* Flat keyed siblings, so the add box stays mounted (and focused) as rows land above it. */}
              {todos.flatMap((t, i) => [
                lineAt === i && <div key="drop-line" className="week-todos__drop-line" />,
                <TaskRow
                  key={t.id}
                  task={t}
                  lists={lists}
                  onToggle={onToggle}
                  onClick={onOpen}
                  onRename={onRename}
                  onRenameEnter={onCreate && ((task) => openDraft(dayKey, task))}
                  draggable
                  plain
                />,
                anchor === t.sourceId && draftBox((title) => addTodo(day, title, draft.afterId)),
              ])}
              {lineAt === todos.length && <div className="week-todos__drop-line" />}
              {onCreate && <TodoQuickAdd onSubmit={(title) => addTodo(day, title)} />}
            </section>
          );
        })}
        <div ref={sentinelRef} />
      </div>
      <UnscheduledPanel
        tasks={looseTodos}
        lists={lists}
        onToggle={onToggle}
        onOpen={onOpenUnscheduled}
        onRename={onRename}
        onRenameEnter={canAddLoose ? (task) => openDraft(UNSCHEDULED, task) : undefined}
        renderAfter={(t) => looseAnchor === sourceIdOf(t)
          && draftBox((title) => addTodo(null, title, draft.afterId, draft.listId))}
      >
        {canAddLoose && <TodoQuickAdd onSubmit={(title) => addTodo(null, title)} />}
      </UnscheduledPanel>
    </div>
  );
}

export default WeekTodosView;
