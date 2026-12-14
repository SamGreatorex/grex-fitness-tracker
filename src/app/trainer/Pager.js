"use client";

import styles from "./page.module.css";

// Paging for trainer mode's lists (clients, available users, invites).

// Lists show this many per page, so a trainer with lots of clients isn't
// faced with one long scroll.
export const PAGE_SIZE = 10;

// A–Z by name (then email), numbers in order: "Client 2" before "Client 10".
export const byName = (a, b) =>
  (a.name || a.email || "").localeCompare(b.name || b.email || "", undefined, { numeric: true, sensitivity: "base" });

// The slice of `items` for `page` (clamped, in case the list shrank).
export function pageOf(items, page) {
  const pages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  return { pageItems: items.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE), current, pages };
}

// "1–10 of 24" with previous/next buttons; nothing when it all fits on one page.
export default function Pager({ current, pages, total, onChange, label }) {
  if (pages <= 1) return null;
  const from = current * PAGE_SIZE + 1;
  const to = Math.min(total, from + PAGE_SIZE - 1);
  return (
    <nav className={styles.pager} aria-label={`${label} pages`}>
      <button
        type="button"
        className={styles.pagerButton}
        disabled={current === 0}
        onClick={() => onChange(current - 1)}
        aria-label="Previous page"
      >
        ‹
      </button>
      <span className={styles.pagerText}>
        {from}–{to} of {total}
      </span>
      <button
        type="button"
        className={styles.pagerButton}
        disabled={current >= pages - 1}
        onClick={() => onChange(current + 1)}
        aria-label="Next page"
      >
        ›
      </button>
    </nav>
  );
}
