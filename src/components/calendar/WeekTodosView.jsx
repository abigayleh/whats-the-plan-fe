import { useEffect, useRef, useState } from 'react';
import {
  addDays, formatDayShort, isSameDay, isToday, startOfDay,
} from '../../utils/date';
import { getTaskDay, isTaskOnDay, isTaskTimed } from '../../utils/tasks';
import TaskRow from '../lists/TaskRow';
import UnscheduledPanel from './UnscheduledPanel';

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
  const rows = [...section.querySelectorAll('.task-row')];
  const i = rows.findIndex((row) => {
    const { top, height } = row.getBoundingClientRect();
    return clientY < top + height / 2;
  });
  return i === -1 ? rows.length : i;
}

// Days stacked vertically from the focused day, `weekCount` weeks long; scrolling the sentinel
// into view asks for more. Rows can be renamed in place, reordered within a day, dragged to
// another day, or dragged in from the unscheduled panel alongside.
function WeekTodosView({
  focusDate, weekCount, tasks, unscheduledTasks, lists,
  onToggle, onOpen, onOpenUnscheduled, onLoadMore, onRename, onArrange,
}) {
  const sentinelRef = useRef(null);
  const [dropAt, setDropAt] = useState(null); // { dayKey, index } while dragging over a day
  // An arrangement in flight, shown until its save settles: { item, dayKey, ids }.
  const [pending, setPending] = useState(null);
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

  function todosFor(day) {
    const dayKey = day.toDateString();
    let todos = tasks.filter((t) => t.origin === 'task' && isTaskOnDay(t, day) && t.id !== pending?.item.id);
    if (pending?.dayKey !== dayKey) return sortDay(todos, (t) => t.position);
    todos = [...todos, pending.item];
    return sortDay(todos, (t) => pending.ids.indexOf(t.id));
  }

  async function handleDrop(e, day, current) {
    e.preventDefault();
    setDropAt(null);
    const id = e.dataTransfer.getData('text/plain');
    const item = tasks.find((t) => t.id === id) ?? unscheduledTasks.find((t) => t.id === id);
    if (!item) return;
    const moving = !getTaskDay(item) || !isSameDay(getTaskDay(item), day);
    // Moving one day of a repeating to-do would drag its whole series along.
    if (moving && item.isRecurring) return;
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
        {days.map((day) => {
          const dayKey = day.toDateString();
          const todos = todosFor(day);
          const lineAt = dropAt?.dayKey === dayKey ? dropAt.index : null;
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
              {todos.length === 0 && lineAt == null && <p className="week-todos__empty">—</p>}
              {todos.map((t, i) => (
                <div key={t.id}>
                  {lineAt === i && <div className="week-todos__drop-line" />}
                  <TaskRow
                    task={t}
                    lists={lists}
                    onToggle={onToggle}
                    onClick={onOpen}
                    onRename={onRename}
                    draggable
                    plain
                  />
                </div>
              ))}
              {lineAt === todos.length && <div className="week-todos__drop-line" />}
            </section>
          );
        })}
        <div ref={sentinelRef} />
      </div>
      <UnscheduledPanel
        tasks={unscheduledTasks}
        lists={lists}
        onToggle={onToggle}
        onOpen={onOpenUnscheduled}
      />
    </div>
  );
}

export default WeekTodosView;
