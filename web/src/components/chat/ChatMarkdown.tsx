"use client";

import Link from "next/link";
import type { ReactNode } from "react";

function isSafeHref(href: string): boolean {
  return (
    href.startsWith("/") ||
    href.startsWith("https://") ||
    href.startsWith("http://")
  );
}

/** Lightweight zero-dependency inline markdown (**bold**, `code`, [label](url)). */
function renderInline(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={i} className="font-extrabold text-ink">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={i}
          className="rounded bg-canvas px-1 py-0.5 font-mono text-[12px]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    const linkMatch = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    if (linkMatch) {
      const [, label, rawHref] = linkMatch;
      const href = rawHref.trim();
      if (isSafeHref(href)) {
        if (href.startsWith("/")) {
          return (
            <Link
              key={i}
              href={href}
              className="font-bold text-brand underline underline-offset-2"
            >
              {label}
            </Link>
          );
        }
        return (
          <a
            key={i}
            href={href}
            target="_blank"
            rel="noreferrer"
            className="font-bold text-brand underline underline-offset-2"
          >
            {label}
          </a>
        );
      }
    }
    return part;
  });
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|")) return false;
  const cells = parseTableRow(trimmed);
  return cells.length >= 2 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

export function ChatMarkdown({ content }: { content: string }) {
  const lines = content.split("\n");
  const blocks: ReactNode[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      blocks.push(<div key={`sp-${i}`} className="h-1" />);
      continue;
    }

    // Markdown table block
    if (
      trimmed.includes("|") &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = parseTableRow(trimmed);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].trim().includes("|")) {
        rows.push(parseTableRow(lines[i]));
        i++;
      }
      i -= 1;

      blocks.push(
        <div
          key={`tbl-${i}`}
          className="my-1.5 overflow-x-auto rounded-xl border border-line bg-canvas/50"
        >
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-line bg-surface-subtle">
                {headers.map((h, hi) => (
                  <th
                    key={hi}
                    className="whitespace-nowrap px-2.5 py-1.5 font-extrabold text-muted"
                  >
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr key={ri} className="border-b border-line/60 last:border-b-0">
                  {headers.map((_, ci) => (
                    <td
                      key={ci}
                      className="whitespace-nowrap px-2.5 py-1.5 font-semibold text-ink tabular-nums"
                    >
                      {renderInline(row[ci] ?? "")}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    if (/^#{1,3}\s+/.test(trimmed)) {
      blocks.push(
        <p key={i} className="pt-1 text-sm font-extrabold">
          {renderInline(trimmed.replace(/^#{1,3}\s+/, ""))}
        </p>
      );
      continue;
    }

    if (/^---+$/.test(trimmed)) {
      blocks.push(<hr key={i} className="my-1.5 border-line" />);
      continue;
    }

    if (/^[-•*]\s+/.test(trimmed)) {
      blocks.push(
        <div key={i} className="flex items-start gap-1.5">
          <span className="mt-0.5 text-brand" aria-hidden>
            •
          </span>
          <span className="flex-1">
            {renderInline(trimmed.replace(/^[-•*]\s+/, ""))}
          </span>
        </div>
      );
      continue;
    }

    if (/^\d+[.)]\s+/.test(trimmed)) {
      const m = /^(\d+[.)])\s+(.*)$/.exec(trimmed);
      if (m) {
        blocks.push(
          <div key={i} className="flex items-start gap-1.5">
            <span className="shrink-0 font-bold text-brand tabular-nums">
              {m[1]}
            </span>
            <span className="flex-1">{renderInline(m[2])}</span>
          </div>
        );
        continue;
      }
    }

    if (trimmed.startsWith("근거:")) {
      blocks.push(
        <p
          key={i}
          className="mt-1 border-t border-line/70 pt-1.5 text-[11px] font-medium text-muted"
        >
          {renderInline(trimmed)}
        </p>
      );
      continue;
    }

    blocks.push(<p key={i}>{renderInline(line)}</p>);
  }

  return <div className="space-y-1.5">{blocks}</div>;
}
