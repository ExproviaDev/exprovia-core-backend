import ExcelJS from 'exceljs';

/** The columns of every lead export (CSV and Excel) */
export const EXPORT_HEADER = [
  'id',
  'site',
  'fullName',
  'email',
  'phone',
  'company',
  'serviceInterest',
  'goal',
  'budget',
  'projectType',
  'marketingConsent',
  'unsubscribed',
  'status',
  'sync',
  'sourcePageUrl',
  'message',
  'utmSource',
  'utmMedium',
  'utmCampaign',
  'createdAt',
];

/**
 * A one-sheet .xlsx. Every value is written as plain text or a real date, never as a formula,
 * so "=HYPERLINK(…)" typed into a form stays text (no formula injection).
 */
export async function toXlsx(sheetName: string, header: string[], rows: unknown[][]) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet(sheetName, { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.addRow(header).font = { bold: true };
  for (const row of rows) {
    sheet.addRow(
      row.map((v) =>
        v == null
          ? ''
          : v instanceof Date
            ? v
            : typeof v === 'object'
              ? JSON.stringify(v)
              : typeof v === 'number' || typeof v === 'boolean'
                ? v
                : { richText: [{ text: String(v) }] },
      ),
    );
  }
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: header.length } };
  sheet.columns.forEach((col, i) => {
    const longest = Math.max(header[i]!.length, ...rows.slice(0, 200).map((r) => String(r[i] ?? '').length));
    col.width = Math.min(60, Math.max(10, longest + 2));
    if (rows.some((r) => r[i] instanceof Date)) col.numFmt = 'yyyy-mm-dd hh:mm';
  });
  return new Uint8Array(await book.xlsx.writeBuffer());
}
