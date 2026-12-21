// Phone tables: under 640px each row is shown as a card (see .table in
// index.css). Every cell needs its column's name to show beside the value, so
// this copies each header's text onto the cells below it as data-label. It
// watches the page, so new rows, new pages and a language change are covered.

function label(table: HTMLTableElement) {
  const head = table.tHead?.rows[table.tHead.rows.length - 1];
  if (!head) return;
  const names: string[] = [];
  for (const th of Array.from(head.cells)) {
    for (let i = 0; i < th.colSpan; i++) names.push(th.textContent?.trim() ?? "");
  }
  const rows = [...Array.from(table.tBodies).flatMap((b) => Array.from(b.rows)), ...Array.from(table.tFoot?.rows ?? [])];
  for (const row of rows) {
    let col = 0;
    for (const td of Array.from(row.cells)) {
      // A cell across several columns (a total, "no results") has no single name.
      const name = td.colSpan > 1 ? "" : names[col] ?? "";
      if (td.getAttribute("data-label") !== name) td.setAttribute("data-label", name);
      col += td.colSpan;
    }
  }
}

export function startTableCards() {
  let queued = false;
  const run = () => {
    queued = false;
    document.querySelectorAll<HTMLTableElement>("table.table").forEach(label);
  };
  // Only element and text changes are watched, so setting data-label doesn't retrigger it.
  new MutationObserver(() => {
    if (!queued) { queued = true; requestAnimationFrame(run); }
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
  run();
}
