import { visit } from 'unist-util-visit';

const ESCAPE = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };

function escapeHtml(text) {
  return text.replace(/[&<>]/g, (ch) => ESCAPE[ch]);
}

export function remarkMermaid() {
  return (tree) => {
    visit(tree, 'code', (node, index, parent) => {
      if (!parent || index === undefined || node.lang !== 'mermaid') return;
      parent.children[index] = {
        type: 'html',
        value: `<pre class="mermaid" data-mermaid>${escapeHtml(node.value)}</pre>`,
      };
    });
  };
}
