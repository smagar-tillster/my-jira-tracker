import React, { useEffect, useMemo, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { hubApi } from '../../services/api';

// Status words in a table cell get a colored chip, so a report reads at a glance.
const CHIPS: [RegExp, string][] = [
  [/^(blocked|fail(ed)?|error|critical|no builder zip)\b/i, 'bg-red-100 text-red-800'],
  [/^(ready|pass(ed)?|ok|done|success)\b/i, 'bg-green-100 text-green-800'],
  [/^(warn(ing)?|needs?|pending|review|partial|high)\b/i, 'bg-amber-100 text-amber-800'],
];

const textOf = (node: React.ReactNode): string =>
  typeof node === 'string' ? node : Array.isArray(node) ? node.map(textOf).join('') : React.isValidElement(node) ? textOf((node.props as { children?: React.ReactNode }).children) : '';

const Cell = ({ children, head }: { children?: React.ReactNode; head?: boolean }) => {
  const t = textOf(children).trim();
  const chip = !head && t.length > 0 && t.length < 60 ? CHIPS.find(([re]) => re.test(t)) : undefined;
  const base = head
    ? 'px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-gray-600 bg-gray-50 border-b border-gray-200 whitespace-nowrap'
    : 'px-3 py-2 align-top text-sm text-gray-800 border-b border-gray-100';
  const Tag = head ? 'th' : 'td';
  return <Tag className={base}>{chip ? <span className={`inline-block rounded px-2 py-0.5 text-xs font-semibold ${chip[1]}`}>{children}</span> : children}</Tag>;
};

/** Markdown report with GitHub-style tables and checklists, status chips, and Jira ticket links. */
export default function MarkdownReport({ source }: { source: string }) {
  const [jiraBase, setJiraBase] = useState('');
  useEffect(() => { hubApi.getConfig().then(c => setJiraBase(c.jiraBase)).catch(() => {}); }, []);

  // NGK-123 outside of an existing link or code span becomes a link to the ticket.
  const linked = useMemo(() => {
    if (!jiraBase) return source;
    return source.split(/(`[^`]*`|\[[^\]]*\]\([^)]*\))/g).map((part, i) =>
      i % 2 ? part : part.replace(/\b([A-Z][A-Z0-9]+-\d+)\b/g, `[$1](${jiraBase}/browse/$1)`)).join('');
  }, [source, jiraBase]);

  return (
    <article className="max-w-6xl mx-auto prose prose-sm prose-slate prose-headings:font-semibold prose-h1:text-xl prose-h2:text-base prose-h2:mt-6 prose-h2:pb-1 prose-h2:border-b prose-h2:border-gray-200 prose-a:text-blue-700 prose-li:my-0.5 prose-code:before:content-none prose-code:after:content-none prose-code:bg-gray-100 prose-code:px-1 prose-code:rounded">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          a: ({ node, ...p }) => <a {...p} target="_blank" rel="noopener noreferrer" />,
          table: ({ node, ...p }) => <div className="not-prose my-4 overflow-x-auto rounded-lg border border-gray-200 bg-white"><table className="min-w-full border-collapse" {...p} /></div>,
          th: ({ children }) => <Cell head>{children}</Cell>,
          td: ({ children }) => <Cell>{children}</Cell>,
          input: ({ node, ...p }) => <input {...p} className="mr-2 align-middle" readOnly />,
          li: ({ node, className, ...p }) => <li {...p} className={`${className || ''}${className?.includes('task-list-item') ? ' list-none -ml-5' : ''}`} />,
        }}
      >
        {linked}
      </ReactMarkdown>
    </article>
  );
}
