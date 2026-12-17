// The app and the Deno function resolve the HTML parser through different
// package managers. Only text nodes ever leave this traversal.
interface HtmlNode {
  type: string;
  tagName?: string;
  value?: string;
  children?: HtmlNode[];
}

const excluded = new Set(['script', 'style', 'template', 'iframe', 'object', 'embed', 'svg', 'math']);

export function plainText(root: HtmlNode): string {
  const stack = [root];
  const parts: string[] = [];
  while (stack.length) {
    const node = stack.pop()!;
    if (node.type === 'text' && node.value) parts.push(node.value);
    if (!node.children || (node.tagName && excluded.has(node.tagName))) continue;
    for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
  }
  return parts.join('');
}

export function encodeQuizText(text: string): string {
  return text.trim().replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
