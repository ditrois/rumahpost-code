import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";

import { readSheetRows } from "@/lib/import-rumah123/workbook";

async function buildWorkbookBuffer(): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();

  const rumah = workbook.addWorksheet("rumah");
  rumah.addRow([
    "no",
    "tipe properti",
    "kategori",
    "jenis properti",
    "id area",
    "luas tanah",
    "luas bangunan",
    "harga",
    "periode sewa",
    "judul iklan",
    "deskripsi iklan",
    "gambar cover utama",
    "kamar tidur",
    "kamar mandi",
    "jumlah lantai",
  ]);
  rumah.addRow([
    1,
    "Residensial",
    "Dijual",
    "Rumah",
    12345,
    150,
    120,
    1_500_000_000,
    "",
    "Rumah Asri Gianyar",
    "Deskripsi baris satu.\nDijual Rumah di Saba, Kec. Blahbatuh, Kab. Gianyar, Bali.",
    "cover.jpg",
    3,
    2,
    1,
  ]);

  // "tanah" deliberately puts "harga" and "judul iklan" in DIFFERENT column
  // positions than "rumah" — a positional reader would silently misread this.
  const tanah = workbook.addWorksheet("tanah");
  tanah.addRow([
    "no",
    "tipe properti",
    "kategori",
    "jenis properti",
    "id area",
    "luas tanah",
    "satuan tanah",
    "judul iklan",
    "harga",
    "satuan harga",
    "periode sewa",
    "deskripsi iklan",
    "gambar cover utama",
  ]);
  tanah.addRow([
    2,
    "Tanah",
    "Disewa",
    "Tanah",
    54321,
    500,
    "m2",
    "Tanah Strategis Sanur",
    50_000_000,
    "per tahun",
    "Tahunan",
    "Deskripsi tanah.\nDisewakan Tanah di Kec. Denpasar Selatan, Kota Denpasar, Bali.",
    "",
  ]);

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}

describe("readSheetRows", () => {
  it("maps 'rumah' rows by column name", async () => {
    const buffer = await buildWorkbookBuffer();
    const rows = await readSheetRows(buffer, "rumah");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      no: "1",
      kategori: "Dijual",
      harga: "1500000000",
      "judul iklan": "Rumah Asri Gianyar",
      "kamar tidur": "3",
    });
  });

  it("maps 'tanah' rows by column name even though the column order differs from 'rumah'", async () => {
    const buffer = await buildWorkbookBuffer();
    const rows = await readSheetRows(buffer, "tanah");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      no: "2",
      "judul iklan": "Tanah Strategis Sanur",
      harga: "50000000",
      "periode sewa": "Tahunan",
    });
  });

  it("returns an empty array for a sheet that does not exist", async () => {
    const buffer = await buildWorkbookBuffer();
    expect(await readSheetRows(buffer, "apartemen")).toEqual([]);
  });
});
