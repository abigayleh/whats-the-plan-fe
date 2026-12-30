import { useEffect, useRef, useState } from 'react';

// Type-to-rename title for a TaskRow. Clicks and keys stay inside the field so the row's own
// click-to-open doesn't fire; Enter or leaving saves, Escape (or an emptied title) reverts.
function TaskTitleInput({ title, onRename }) {
  const [value, setValue] = useState(title);
  const cancelled = useRef(false);
  useEffect(() => { setValue(title); }, [title]);

  function commit() {
    const next = value.trim();
    if (!cancelled.current && next && next !== title) onRename(next);
    else setValue(title);
    cancelled.current = false;
  }

  return (
    <input
      className="task-row__title-input"
      value={value}
      aria-label="To-do name"
      onChange={(e) => setValue(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onBlur={commit}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          cancelled.current = true;
          e.currentTarget.blur();
        }
      }}
    />
  );
}

export default TaskTitleInput;
