import { PassThrough } from "node:stream";

import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";

import { readSheetRows } from "@/lib/import-rumah123/workbook";

describe("patched ExcelJS archive dependencies", () => {
  it("round-trips streaming ZIP output through the workbook reader", async () => {
    // Streaming XLSX uses archiver, unlike writeBuffer's JSZip path. Exercise
    // both it and the reader after the scoped security dependency overrides.
    const output = new PassThrough();
    const chunks: Buffer[] = [];
    output.on("data", (chunk: Buffer) => chunks.push(chunk));
    const ended = new Promise<void>((resolve, reject) => {
      output.once("end", resolve);
      output.once("error", reject);
    });
    const writer = new ExcelJS.stream.xlsx.WorkbookWriter({
      stream: output,
      useSharedStrings: true,
      useStyles: true,
    });
    const sheet = writer.addWorksheet("tanah");
    sheet.addRow(["judul iklan", "luas tanah", "harga"]).commit();
    sheet.addRow(["Tanah uji lokal", 125.5, 300_000_000]).commit();
    sheet.commit();
    await writer.commit();
    await ended;

    const restored = await readSheetRows(Buffer.concat(chunks), "tanah");
    expect(restored).toEqual([{
      "judul iklan": "Tanah uji lokal",
      "luas tanah": "125.5",
      harga: "300000000",
    }]);
  });
});
