import TaskRow from '../lists/TaskRow';

// One labeled block of draggable to-do rows — shared by UnscheduledPanel (week/day tray)
// and DayTodoPanel (day view's Today/Unscheduled split) so neither duplicates this markup.
// Optional: rename props for the rows, `renderAfter(task)` for an add box below one, and
// `children` after the rows.
function TaskRowGroup({
  title, tasks, lists, onToggle, onOpen, emptyLabel, onRename, onRenameEnter, renderAfter, children,
}) {
  return (
    <section className="task-row-group">
      {title && <h3 className="task-row-group__title">{title}</h3>}
      {tasks.length === 0 && <p className="task-row-group__empty">{emptyLabel}</p>}
      {/* Flat keyed siblings, so an add box below a row stays mounted as rows land above it. */}
      {tasks.flatMap((task) => [
        <TaskRow
          key={task.id}
          task={task}
          lists={lists}
          day={task.shownDay}
          onToggle={onToggle}
          onClick={onOpen}
          onRename={onRename}
          onRenameEnter={onRenameEnter}
          draggable
        />,
        renderAfter?.(task),
      ])}
      {children}
    </section>
  );
}

export default TaskRowGroup;
