import { Extension } from '@tiptap/core';

const BLOCKS = ['paragraph', 'heading'];
const LISTS = ['bulletList', 'orderedList', 'taskList'];
const LIST_ITEMS = ['taskItem', 'listItem'];
const MAX_INDENT = 4;

// The node's indent one step along, or null when it's already at that end of the range.
const stepped = (node, step) => {
  const indent = Math.min(MAX_INDENT, Math.max(0, node.attrs.indent + step));
  return indent === node.attrs.indent ? null : indent;
};

// Steps the `indent` attribute of every block in the selection. setNodeMarkup keeps
// positions stable, so iterating the live doc is safe.
const shiftBlocks = (step) => ({ state, tr, dispatch }) => {
  let changed = false;
  state.doc.nodesBetween(state.selection.from, state.selection.to, (node, pos) => {
    if (!BLOCKS.includes(node.type.name)) return;
    const indent = stepped(node, step);
    if (indent === null) return;
    tr.setNodeMarkup(pos, undefined, { ...node.attrs, indent });
    changed = true;
  });
  if (changed && dispatch) dispatch(tr);
  return changed;
};

// Steps the whole list around the cursor — the fallback when its first item can't nest.
const shiftList = (step) => ({ state, tr, dispatch }) => {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (LISTS.includes(node.type.name)) {
      const indent = stepped(node, step);
      if (indent === null) return false;
      if (dispatch) dispatch(tr.setNodeMarkup($from.before(depth), undefined, { ...node.attrs, indent }));
      return true;
    }
  }
  return false;
};

// Outranks the list item's own Shift-Tab, which would lift the first bullet out of an
// indented list instead of stepping the list back. Unindented lists fall through to it.
const OutdentList = Extension.create({
  name: 'outdentList',
  priority: 150,
  addKeyboardShortcuts() {
    return { 'Shift-Tab': () => this.editor.commands.command(shiftList(-1)) };
  },
});

const listItemAt = (editor) => LIST_ITEMS.find((name) => editor.isActive(name));

// Inside a list, indenting nests the item; anywhere else it steps a data-indent level
// that the stylesheet turns into a left margin.
const Indent = Extension.create({
  name: 'indent',
  // Below the default, so list items, table cells and the slash/@ menus handle Tab first.
  priority: 50,

  addExtensions() {
    return [OutdentList];
  },

  addGlobalAttributes() {
    return [{
      types: [...BLOCKS, ...LISTS],
      attributes: {
        indent: {
          default: 0,
          parseHTML: (el) => Number(el.getAttribute('data-indent')) || 0,
          renderHTML: ({ indent }) => (indent ? { 'data-indent': indent } : {}),
        },
      },
    }];
  },

  addCommands() {
    return {
      indentBlock: () => (props) => {
        const item = listItemAt(props.editor);
        if (!item) return shiftBlocks(1)(props);
        return props.commands.sinkListItem(item) || shiftList(1)(props);
      },
      outdentBlock: () => (props) => {
        const item = listItemAt(props.editor);
        if (!item) return shiftBlocks(-1)(props);
        return shiftList(-1)(props) || props.commands.liftListItem(item);
      },
    };
  },

  // Always claims the key, so Tab never throws focus out of the page mid-sentence.
  addKeyboardShortcuts() {
    return {
      Tab: () => { this.editor.commands.indentBlock(); return true; },
      'Shift-Tab': () => { this.editor.commands.outdentBlock(); return true; },
    };
  },
});

export default Indent;
