// 公告正文里的特色内容：```post、```link、```xiaomeng 三种代码块。
//
// 和 mermaid 一样要在 remark 阶段换掉，否则源码会被 Shiki 拆成着色 span。
// 这里只留一个占位，真正的内容在 lib/embeds.ts 里生成：帖子视窗要查别的集合，
// 而 Markdown 是在加载器里渲染的，那时候集合还没建好。

import { visit } from 'unist-util-visit';

const KINDS = new Set(['post', 'link', 'xiaomeng']);

export function remarkEmbed() {
  return (tree) => {
    visit(tree, 'code', (node, index, parent) => {
      if (!parent || index === undefined || !KINDS.has(node.lang)) return;
      parent.children[index] = {
        type: 'html',
        value: `<div data-embed="${node.lang}" data-value="${encodeURIComponent(node.value)}"></div>`,
      };
    });
  };
}
