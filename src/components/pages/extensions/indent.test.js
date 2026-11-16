import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TableKit } from '@tiptap/extension-table';
import indent from './indent';

const editorWith = (content) => new Editor({
  element: document.createElement('div'),
  extensions: [StarterKit, TableKit, indent],
  content,
});

describe('indent extension', () => {
  it('steps a plain block up to a ceiling and back down to zero', () => {
    const editor = editorWith('<p>Hello</p>');
    const level = () => editor.getJSON().content[0].attrs.indent;

    for (let i = 0; i < 6; i += 1) editor.commands.indentBlock();
    expect(level()).toBe(4);

    for (let i = 0; i < 6; i += 1) editor.commands.outdentBlock();
    expect(level()).toBe(0);
  });

  it('nests the list item instead when the cursor is inside a list', () => {
    const editor = editorWith('<ul><li><p>One</p></li><li><p>Two</p></li></ul>');
    editor.commands.setTextSelection(9);

    editor.commands.indentBlock();

    // The second item becomes a sublist of the first, so the outer list has one child.
    const [list] = editor.getJSON().content;
    expect(list.content).toHaveLength(1);
    expect(list.content[0].content[1].type).toBe('bulletList');
  });

  it('keeps the level in the saved document', () => {
    const editor = editorWith({
      type: 'doc',
      content: [{ type: 'paragraph', attrs: { indent: 3 }, content: [{ type: 'text', text: 'Hi' }] }],
    });
    expect(editor.getJSON().content[0].attrs.indent).toBe(3);
    expect(editor.getHTML()).toContain('data-indent="3"');
  });

  describe('Tab key', () => {
    const LIST = '<ul><li><p>One</p></li><li><p>Two</p></li></ul>';
    // A real keydown through the view: the keyboardShortcut command drops selection-only moves.
    const press = (editor, key) => {
      const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: key === 'Shift-Tab' });
      editor.view.someProp('handleKeyDown', (handle) => handle(editor.view, event));
    };

    it('indents the whole list from its first bullet, which has nothing to nest under', () => {
      const editor = editorWith(LIST);
      editor.commands.setTextSelection(3);

      press(editor, 'Tab');
      expect(editor.getJSON().content[0].attrs.indent).toBe(1);
      expect(editor.getHTML()).toContain('<ul data-indent="1">');

      press(editor, 'Shift-Tab');
      const [list] = editor.getJSON().content;
      expect(list.type).toBe('bulletList');
      expect(list.attrs.indent).toBe(0);
    });

    it('nests a later bullet, and Shift-Tab lifts it back out', () => {
      const editor = editorWith(LIST);
      editor.commands.setTextSelection(9);

      press(editor, 'Tab');
      expect(editor.getJSON().content[0].content).toHaveLength(1);

      press(editor, 'Shift-Tab');
      expect(editor.getJSON().content[0].content).toHaveLength(2);
    });

    it('indents a plain paragraph', () => {
      const editor = editorWith('<p>Hello</p>');
      press(editor, 'Tab');
      expect(editor.getJSON().content[0].attrs.indent).toBe(1);
    });

    it('still moves between table cells', () => {
      const editor = editorWith('<table><tr><td><p>A</p></td><td><p>B</p></td></tr></table>');
      editor.commands.setTextSelection(4);

      press(editor, 'Tab');
      expect(editor.state.selection.$from.parent.textContent).toBe('B');
      expect(editor.getHTML()).not.toContain('data-indent');
    });
  });
});
