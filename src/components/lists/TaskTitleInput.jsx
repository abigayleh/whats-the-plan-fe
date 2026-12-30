import { useRef, useState } from 'react';

// Click-to-rename title for a TaskRow. It stays plain text until clicked, so the row can still be
// dragged by its title (an input would grab the drag as a text selection). Enter or leaving
// saves (Enter then calls `onEnter`); Escape or an emptied name reverts. Clicks and keys never
// reach the row's own handlers.
function TaskTitleInput({ title, onRename, onEnter }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(title);
  const cancelled = useRef(false);

  if (!editing) {
    return (
      // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
      <span
        className="task-row__title-text"
        onClick={(e) => {
          e.stopPropagation();
          setValue(title);
          setEditing(true);
        }}
      >
        {title}
      </span>
    );
  }

  function commit() {
    const next = value.trim();
    if (!cancelled.current && next && next !== title) onRename(next);
    cancelled.current = false;
    setEditing(false);
  }

  return (
    <input
      className="task-row__title-input"
      value={value}
      // Sized to the text (field-sizing does it exactly where supported), leaving the row draggable.
      size={Math.max(value.length, 1)}
      onChange={(e) => setValue(e.target.value)}
      aria-label="To-do name"
      // eslint-disable-next-line jsx-a11y/no-autofocus
      autoFocus
      onClick={(e) => e.stopPropagation()}
      onBlur={commit}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') cancelled.current = true;
        if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
        if (e.key === 'Enter') onEnter?.();
      }}
    />
  );
}

export default TaskTitleInput;
