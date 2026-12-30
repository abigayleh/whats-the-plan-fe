import { useEffect, useRef } from 'react';
import {
  addDays, formatDayShort, isToday, startOfWeek,
} from '../../utils/date';
import { isTaskOnDay, isTaskTimed } from '../../utils/tasks';
import TaskRow from '../lists/TaskRow';
import UnscheduledPanel from './UnscheduledPanel';

// Each day's to-dos, timed first. Events are omitted — this is the to-do list mode.
function todosForDay(tasks, day) {
  return tasks
    .filter((t) => t.origin === 'task' && isTaskOnDay(t, day))
    .sort((a, b) => {
      const at = isTaskTimed(a);
      const bt = isTaskTimed(b);
      if (at && bt) return a.scheduledStart - b.scheduledStart;
      if (at !== bt) return at ? -1 : 1;
      return 0;
    });
}

// Days stacked vertically from the focused week, `weekCount` weeks long. Scrolling the
// sentinel at the bottom into view asks for more weeks; unscheduled to-dos sit alongside.
function WeekTodosView({
  focusDate, weekCount, tasks, unscheduledTasks, lists,
  onToggle, onOpen, onOpenUnscheduled, onLoadMore,
}) {
  const sentinelRef = useRef(null);
  const start = startOfWeek(focusDate);
  const days = Array.from({ length: weekCount * 7 }, (_, i) => addDays(start, i));

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || !sentinelRef.current) return undefined;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) onLoadMore();
    });
    observer.observe(sentinelRef.current);
    return () => observer.disconnect();
  }, [onLoadMore]);

  return (
    <div className="week-todos calendar-side-split">
      <div className="week-todos__days">
        {days.map((day) => {
          const todos = todosForDay(tasks, day);
          return (
            <section key={day.toISOString()} className={`week-todos__day${isToday(day) ? ' week-todos__day--today' : ''}`}>
              <h3 className="week-todos__head">{formatDayShort(day)}</h3>
              {todos.length === 0
                ? <p className="week-todos__empty">—</p>
                : todos.map((t) => (
                  <TaskRow key={t.id} task={t} lists={lists} onToggle={onToggle} onClick={onOpen} plain />
                ))}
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
