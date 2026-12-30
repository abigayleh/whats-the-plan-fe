import { useRef, useState } from 'react';

// "Add a to-do…" field. Enter submits and clears it for the next one; leaving with text submits
// too, while Escape or leaving it empty cancels. A failed save puts the typed title back.
// `asRow` dresses it as a to-do row, empty checkbox and all, for adding between rows.
function TodoQuickAdd({
  onSubmit, onCancel, autoFocus = false, asRow = false,
}) {
  const [value, setValue] = useState('');
  const cancelled = useRef(false);

  function submit() {
    const title = value.trim();
    setValue('');
    if (title) onSubmit(title).catch(() => setValue((v) => v || title));
  }

  const input = (
    <input
      type="text"
      className="quick-add-input"
      placeholder="Add a to-do…"
      aria-label="New to-do"
      value={value}
      // eslint-disable-next-line jsx-a11y/no-autofocus
      autoFocus={autoFocus}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => {
        if (!cancelled.current) submit();
        cancelled.current = false;
        onCancel?.();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          submit();
        }
        if (e.key === 'Escape') {
          cancelled.current = true;
          setValue('');
          e.currentTarget.blur();
        }
      }}
    />
  );
  if (!asRow) return input;
  return (
    <div className="task-row task-row--draft">
      <span className="task-row__check" aria-hidden="true" />
      {input}
    </div>
  );
}

export default TodoQuickAdd;
