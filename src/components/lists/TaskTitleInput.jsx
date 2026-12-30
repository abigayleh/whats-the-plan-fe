import { useRef, useState } from 'react';

// Click-to-rename title for a TaskRow. It stays plain text until clicked, so the row can still be
// dragged by its title (an input would grab the drag as a text selection). Enter or leaving
// saves; Escape or an emptied name reverts. Clicks and keys never reach the row's own handlers.
function TaskTitleInput({ title, onRename }) {
  const [editing, setEditing] = useState(false);
  const cancelled = useRef(false);

  if (!editing) {
    return (
      // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
      <span
        className="task-row__title-text"
        onClick={(e) => {
          e.stopPropagation();
          setEditing(true);
        }}
      >
        {title}
      </span>
    );
  }

  function commit(e) {
    const next = e.target.value.trim();
    if (!cancelled.current && next && next !== title) onRename(next);
    cancelled.current = false;
    setEditing(false);
  }

  return (
    <input
      className="task-row__title-input"
      defaultValue={title}
      aria-label="To-do name"
      // eslint-disable-next-line jsx-a11y/no-autofocus
      autoFocus
      onClick={(e) => e.stopPropagation()}
      onBlur={commit}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') cancelled.current = true;
        if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
      }}
    />
  );
}

export default TaskTitleInput;
