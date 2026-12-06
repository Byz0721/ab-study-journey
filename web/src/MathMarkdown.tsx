import React, { useMemo } from 'react';
import katex from 'katex';

interface Props {
  content: string;
  className?: string;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function renderLatex(tex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(tex.trim(), {
      displayMode,
      throwOnError: false,
      strict: false,
    });
  } catch {
    return `<code>${escapeHtml(tex)}</code>`;
  }
}

function renderMarkdownWithMath(raw: string): string {
  if (!raw) return '';
  const mathBlocks: string[] = [];
  const stash = (html: string) => {
    const idx = mathBlocks.length;
    mathBlocks.push(html);
    return `@@MATH_${idx}@@`;
  };

  // Display math $$...$$ or \[...\]
  let text = raw.replace(/\$\$([\s\S]+?)\$\$/g, (_, m) => stash(`<div class="math-block">${renderLatex(m, true)}</div>`));
  text = text.replace(/\\\[([\s\S]+?)\\\]/g, (_, m) => stash(`<div class="math-block">${renderLatex(m, true)}</div>`));

  // Inline math $...$ or \(...\)
  text = text.replace(/\\\((.+?)\\\)/g, (_, m) => stash(renderLatex(m, false)));
  text = text.replace(/(?<!\\)\$([^$\n]+?)\$/g, (_, m) => stash(renderLatex(m, false)));

  // Escape HTML on remaining prose
  text = escapeHtml(text);

  // Code blocks ```...```
  text = text.replace(/```(\w*)\n([\s\S]*?)```/g, (_, _lang, code) => `<pre class="md-pre"><code>${code}</code></pre>`);
  // Inline code
  text = text.replace(/`([^`\n]+)`/g, '<code class="md-code">$1</code>');
  // Headings
  text = text.replace(/^### (.+)$/gm, '<h4>$1</h4>');
  text = text.replace(/^## (.+)$/gm, '<h3>$1</h3>');
  text = text.replace(/^# (.+)$/gm, '<h2>$1</h2>');
  // Bold & italic
  text = text.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/\*(.+?)\*/g, '<em>$1</em>');
  // Bullet lists
  text = text.replace(/^(?:-|\*) (.+)$/gm, '<li>$1</li>');
  text = text.replace(/(<li>[\s\S]*?<\/li>)/g, '<ul>$1</ul>');
  text = text.replace(/<\/ul>\s*<ul>/g, '');
  // Paragraphs / line breaks
  text = text.replace(/\n{2,}/g, '</p><p>');
  text = text.replace(/\n/g, '<br/>');
  text = `<p>${text}</p>`;
  text = text.replace(/<p>\s*(<h[234]>|<pre|<ul|<div class="math-block")/g, '$1');
  text = text.replace(/(<\/h[234]>|<\/pre>|<\/ul>|<\/div>)\s*<\/p>/g, '$1');

  // Restore math
  text = text.replace(/@@MATH_(\d+)@@/g, (_, i) => mathBlocks[Number(i)] || '');
  return text;
}

export const MathMarkdown: React.FC<Props> = ({ content, className }) => {
  const html = useMemo(() => renderMarkdownWithMath(content), [content]);
  return <div className={`math-md ${className || ''}`} dangerouslySetInnerHTML={{ __html: html }} />;
};
