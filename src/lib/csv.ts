// Stops Excel formula injection: a cell that starts with = + - @ (or a tab / CR) gets a leading '
export const csvCell = (v: unknown) => {
  let s =
    v == null
      ? ''
      : v instanceof Date
        ? v.toISOString()
        : typeof v === 'object'
          ? JSON.stringify(v)
          : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

// The BOM makes Excel read the file as UTF-8 (Bangla and other non-English names show right)
export const toCsv = (header: string[], rows: unknown[][]) =>
  '\uFEFF' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
