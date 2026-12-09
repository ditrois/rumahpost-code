import ExcelJS from "exceljs";

import type { RawRow } from "@/lib/import-rumah123/types";

// Reads the mass_upload_template.xlsx sheets into plain row records keyed by
// column NAME (trimmed, lower-cased) — never by column position, since the
// "rumah" and "tanah" sheets have different columns in a different order.

function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") {
    if ("richText" in value) {
      return value.richText.map((fragment) => fragment.text).join("");
    }
    if ("text" in value && typeof value.text === "string") return value.text;
    if ("result" in value) return cellText(value.result as ExcelJS.CellValue);
  }
  return String(value);
}

/**
 * Reads one worksheet's data rows keyed by its header row (row 1), matched
 * by column name. Returns [] when the sheet does not exist (the caller
 * decides whether that is fatal — an import ZIP need not contain both
 * "rumah" and "tanah" sheets with data). Rows that are entirely blank are
 * skipped (trailing empty rows are common in exported spreadsheets).
 */
export async function readSheetRows(
  workbookBuffer: Buffer,
  sheetName: string,
): Promise<RawRow[]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(workbookBuffer as unknown as ExcelJS.Buffer);
  const worksheet = workbook.getWorksheet(sheetName);
  if (!worksheet) return [];

  const headers: Record<number, string> = {};
  worksheet.getRow(1).eachCell({ includeEmpty: true }, (headerCell, colNumber) => {
    const header = cellText(headerCell.value).trim().toLowerCase();
    if (header) headers[colNumber] = header;
  });

  const rows: RawRow[] = [];
  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const record: RawRow = {};
    let hasValue = false;
    row.eachCell({ includeEmpty: true }, (dataCell, colNumber) => {
      const header = headers[colNumber];
      if (!header) return;
      const text = cellText(dataCell.value);
      if (text.trim()) hasValue = true;
      record[header] = text;
    });
    if (hasValue) rows.push(record);
  });
  return rows;
}
