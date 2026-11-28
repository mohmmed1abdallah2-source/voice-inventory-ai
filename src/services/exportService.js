import * as XLSX from "xlsx";
import ExcelJS from "exceljs";

function buildRowsAndTotals(items, scopeContext = "") {
  const rows = items.map((item, index) => {
    const countedQty = Number(item.counted_qty || 0);
    const purchasePrice = Number(item.purchase_price || 0);
    const salePrice = Number(item.sale_price || 0);

    return {
      id: index + 1,
      item_name: item.item_name,
      unit: item.unit,
      counted_qty: countedQty,
      purchase_price: purchasePrice,
      sale_price: salePrice,
      row_purchase_total: Number((countedQty * purchasePrice).toFixed(2)),
      row_sale_total: Number((countedQty * salePrice).toFixed(2)),
      expiry_date: item.expiry_date || "",
      updated_at: item.updated_at,
    };
  });

  const totalCountedQty = Number(
    rows.reduce((sum, r) => sum + r.counted_qty, 0).toFixed(2)
  );
  const totalPurchaseAmount = Number(
    rows.reduce((sum, r) => sum + r.row_purchase_total, 0).toFixed(2)
  );
  const totalSaleAmount = Number(
    rows.reduce((sum, r) => sum + r.row_sale_total, 0).toFixed(2)
  );

  return {
    rows,
    summary: {
      scope_context: scopeContext,
      items_count: rows.length,
      total_counted_qty: totalCountedQty,
      total_purchase_amount: totalPurchaseAmount,
      total_sale_amount: totalSaleAmount,
    },
  };
}

function getTimestampName() {
  const now = new Date();
  return `stocktake_${now.toISOString().slice(0, 10)}_${now.getHours()}-${now.getMinutes()}`;
}

export function exportToJSON(items, scopeContext = "", filename = null) {
  const { rows, summary } = buildRowsAndTotals(items, scopeContext);
  const payload = {
    exported_at: new Date().toISOString(),
    summary,
    items: rows,
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json;charset=utf-8",
  });
  triggerDownload(blob, `${filename || getTimestampName()}.json`);
}

function appendTotalRow(rows, summary) {
  return [
    ...rows,
    {
      id: "",
      item_name: "الإجمالي العام (جملة الجرد)",
      unit: "",
      counted_qty: summary.total_counted_qty,
      purchase_price: "",
      sale_price: "",
      row_purchase_total: summary.total_purchase_amount,
      row_sale_total: summary.total_sale_amount,
      expiry_date: "",
      updated_at: "",
    },
  ];
}

export function exportToExcel(items, scopeContext = "") {
  const { rows, summary } = buildRowsAndTotals(items, scopeContext);
  const worksheet = XLSX.utils.json_to_sheet(appendTotalRow(rows, summary));
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Stocktake");
  XLSX.writeFile(workbook, `${getTimestampName()}.xlsx`);
}

export function exportToCSV(items, scopeContext = "") {
  const { rows, summary } = buildRowsAndTotals(items, scopeContext);
  const worksheet = XLSX.utils.json_to_sheet(appendTotalRow(rows, summary));
  const csvOutput = XLSX.utils.sheet_to_csv(worksheet);
  const blob = new Blob(["\\uFEFF" + csvOutput], {
    type: "text/csv;charset=utf-8;",
  });
  triggerDownload(blob, `${getTimestampName()}.csv`);
}

// كشف الصيدلية: تصميم مطابق لبنية النموذج المرفق (ورقتان، 9 أعمدة، 50 سطراً، ملخص وتوقيعات).
export async function exportToPharmacyExcel(items, scopeContext = "") {
  if (!items.length) {
    throw new Error("لا توجد أصناف في الجرد لتصديرها.");
  }
  if (items.length > 50) {
    throw new Error("نموذج كشف الصيدلية يحتوي على 50 سطراً فقط. صدّر أول 50 صنفاً أو قسّم الجرد إلى كشفين.");
  }

  const pharmacyName = window.prompt("اسم الصيدلية:", "") ?? "";
  const section = window.prompt("القسم / الرف:", scopeContext || "") ?? "";
  const reportNumber = window.prompt(
    "رقم الكشف:",
    `INV-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}`
  ) ?? "";
  const inventoryOfficer = window.prompt("مسؤول الجرد:", "") ?? "";
  const movementStatus = window.prompt("حالة الحركة:", "جرد فعلي") ?? "";
  const inventoryDate = new Date().toLocaleDateString("en-CA");

  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Voice Inventory AI";
  workbook.subject = "كشف الجرد الفعلي للصيدلية";
  workbook.title = "كشف الجرد الفعلي للصيدلية";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("كشف الجرد الفعلي", {
    views: [{ rightToLeft: true, state: "normal" }],
    pageSetup: {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.25, right: 0.25, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
    },
  });

  sheet.columns = [
    { width: 6 }, { width: 36 }, { width: 18 }, { width: 16 }, { width: 16 },
    { width: 16 }, { width: 15 }, { width: 20 }, { width: 28 },
  ];
  sheet.mergeCells("A1:I1");
  sheet.mergeCells("B3:C3");
  sheet.mergeCells("E3:F3");
  sheet.mergeCells("H3:I3");
  sheet.mergeCells("B4:C4");
  sheet.mergeCells("E4:F4");
  sheet.mergeCells("H4:I4");
  sheet.mergeCells("A57:E57");
  sheet.mergeCells("A59:C59");
  sheet.mergeCells("D59:F59");
  sheet.mergeCells("G59:I59");
  sheet.mergeCells("A60:C60");
  sheet.mergeCells("D60:F60");
  sheet.mergeCells("G60:I60");

  sheet.getCell("A1").value = "كشف الجرد الفعلي للصيدلية";
  sheet.getCell("A3").value = "اسم الصيدلية:";
  sheet.getCell("D3").value = "القسم / الرف:";
  sheet.getCell("G3").value = "رقم الكشف:";
  sheet.getCell("A4").value = "مسؤول الجرد:";
  sheet.getCell("D4").value = "تاريخ الجرد:";
  sheet.getCell("G4").value = "حالة الحركة:";
  sheet.getCell("B3").value = pharmacyName;
  sheet.getCell("E3").value = section;
  sheet.getCell("H3").value = reportNumber;
  sheet.getCell("B4").value = inventoryOfficer;
  sheet.getCell("E4").value = inventoryDate;
  sheet.getCell("H4").value = movementStatus;

  const headers = [
    "م",
    "اسم الصنف الدوائي / التجاري",
    "الموقع (الرف/الثلاجة)",
    "وحدة القياس",
    "تاريخ الصلاحية",
    "الكمية الفعلية",
    "تكلفة الوحدة",
    "إجمالي القيمة الفعلية",
    "حالة الصنف وملاحظات",
  ];
  headers.forEach((value, index) => {
    sheet.getCell(6, index + 1).value = value;
  });

  const thinGrey = { style: "thin", color: { argb: "FF7A8A90" } };
  const cellBorder = { top: thinGrey, left: thinGrey, bottom: thinGrey, right: thinGrey };
  const titleFill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF143642" } };
  const labelFill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2ECEF" } };
  const headerFill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E4E5F" } };
  const baseFont = { name: "Arial", size: 10, color: { argb: "FF0F172A" } };

  sheet.getRow(1).height = 34;
  sheet.getRow(3).height = 24;
  sheet.getRow(4).height = 24;
  sheet.getRow(6).height = 30;

  const title = sheet.getCell("A1");
  title.font = { name: "Arial", size: 16, bold: true, color: { argb: "FFFFFFFF" } };
  title.fill = titleFill;
  title.alignment = { horizontal: "center", vertical: "middle" };

  ["A3", "D3", "G3", "A4", "D4", "G4"].forEach((address) => {
    const cell = sheet.getCell(address);
    cell.font = { name: "Arial", size: 10, bold: true, color: { argb: "FF1E4E5F" } };
    cell.fill = labelFill;
    cell.alignment = { horizontal: "right", vertical: "middle" };
    cell.border = cellBorder;
  });
  ["B3", "E3", "H3", "B4", "E4", "H4"].forEach((address) => {
    const cell = sheet.getCell(address);
    cell.font = { ...baseFont, size: 11 };
    cell.alignment = { horizontal: "center", vertical: "middle" };
    cell.border = cellBorder;
  });

  for (let col = 1; col <= 9; col += 1) {
    const cell = sheet.getCell(6, col);
    cell.font = { name: "Arial", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = headerFill;
    cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
    cell.border = cellBorder;
  }

  for (let index = 0; index < 50; index += 1) {
    const rowNumber = index + 7;
    const item = items[index];
    const values = item
      ? [
          index + 1,
          item.item_name || "",
          item.location || "",
          item.unit || "",
          item.expiry_date || "",
          Number(item.counted_qty || 0),
          Number(item.purchase_price || 0),
          { formula: `IF(OR(F${rowNumber}="",G${rowNumber}=""),"",F${rowNumber}*G${rowNumber})` },
          item.condition_notes || "",
        ]
      : [
          index + 1, "", "", "", "", "", "",
          { formula: `IF(OR(F${rowNumber}="",G${rowNumber}=""),"",F${rowNumber}*G${rowNumber})` },
          "",
        ];

    values.forEach((value, colIndex) => {
      const cell = sheet.getCell(rowNumber, colIndex + 1);
      cell.value = value;
      cell.font = { ...baseFont, ...(colIndex === 7 ? { bold: true } : {}) };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFFF" } };
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: colIndex === 8 };
      cell.border = cellBorder;
      if (colIndex === 7) cell.numFmt = "#,##0.00";
      if (colIndex === 5 || colIndex === 6) cell.numFmt = "#,##0.##";
    });
    sheet.getRow(rowNumber).height = 22;
  }

  sheet.getCell("A57").value = "الإجمالي العام للجرد الفعلي";
  sheet.getCell("F57").value = { formula: "SUM(F7:F56)" };
  sheet.getCell("H57").value = { formula: "SUM(H7:H56)" };
  for (let col = 1; col <= 9; col += 1) {
    const cell = sheet.getCell(57, col);
    cell.font = { name: "Arial", size: 11, bold: true, color: { argb: "FF143642" } };
    cell.fill = labelFill;
    cell.alignment = { horizontal: "center", vertical: "middle" };
    cell.border = {
      top: thinGrey,
      left: thinGrey,
      right: thinGrey,
      bottom: { style: "double", color: { argb: "FF143642" } },
    };
  }
  sheet.getCell("F57").numFmt = "#,##0.##";
  sheet.getCell("H57").numFmt = "#,##0.00";
  sheet.getRow(57).height = 28;

  sheet.getCell("A59").value = "توقيع القائم بالجرد";
  sheet.getCell("D59").value = "توقيع الصيدلي المسؤول";
  sheet.getCell("G59").value = "الاعتماد";
  ["A59", "D59", "G59"].forEach((address) => {
    const cell = sheet.getCell(address);
    cell.font = { name: "Arial", size: 10, bold: true, color: { argb: "FF1E4E5F" } };
    cell.fill = labelFill;
    cell.alignment = { horizontal: "center", vertical: "middle" };
  });
  sheet.getRow(59).height = 22;
  sheet.getRow(60).height = 30;

  const summary = workbook.addWorksheet("ملخص الجرد", {
    views: [{ rightToLeft: true, state: "normal" }],
    pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 1 },
  });
  summary.columns = [{ width: 5 }, { width: 42 }, { width: 22 }];
  summary.mergeCells("B2:C2");
  summary.getCell("B2").value = "ملخص الجرد الفعلي للصيدلية";
  summary.getCell("B4").value = "البيان";
  summary.getCell("C4").value = "القيمة";
  summary.getCell("B5").value = "عدد الأصناف المسجلة في الجرد";
  summary.getCell("C5").value = { formula: "COUNTA('كشف الجرد الفعلي'!B7:B56)" };
  summary.getCell("B6").value = "إجمالي الكميات الفعلية المعدودة";
  summary.getCell("C6").value = "='كشف الجرد الفعلي'!F57";
  summary.getCell("B7").value = "إجمالي قيمة المخزون الفعلي";
  summary.getCell("C7").value = "='كشف الجرد الفعلي'!H57";
  summary.getCell("B8").value = "عدد الأصناف السليمة";
  summary.getCell("C8").value = { formula: 'COUNTIF(\'كشف الجرد الفعلي\'!I7:I56,"سليم")' };
  summary.getCell("B9").value = "عدد الأصناف التالفة / منتهية الصلاحية";
  summary.getCell("C9").value = { formula: 'COUNTIF(\'كشف الجرد الفعلي\'!I7:I56,"تالف")+COUNTIF(\'كشف الجرد الفعلي\'!I7:I56,"منتهي الصلاحية")' };
  summary.getCell("B10").value = "عدد الأصناف قريبة الانتهاء";
  summary.getCell("C10").value = { formula: 'COUNTIF(\'كشف الجرد الفعلي\'!I7:I56,"قريب الانتهاء")' };
  summary.getRow(2).height = 30;
  summary.getRow(4).height = 26;
  for (let row = 4; row <= 10; row += 1) {
    for (let col = 2; col <= 3; col += 1) {
      const cell = summary.getCell(row, col);
      cell.font = { name: "Arial", size: row === 4 ? 11 : 10, bold: row === 4, color: { argb: row === 4 ? "FFFFFFFF" : "FF0F172A" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: row === 4 ? "FF1E4E5F" : "FFFFFFFF" } };
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      cell.border = cellBorder;
    }
    if (row >= 5) summary.getRow(row).height = 25;
  }
  summary.getCell("B2").font = { name: "Arial", size: 14, bold: true, color: { argb: "FFFFFFFF" } };
  summary.getCell("B2").fill = titleFill;
  summary.getCell("B2").alignment = { horizontal: "center", vertical: "middle" };

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  triggerDownload(blob, `كشف_الجرد_الفعلي_للصيدلية_${getTimestampName()}.xlsx`);
}

export function exportToCSV(items, scopeContext = "") {
  const { rows, summary } = buildRowsAndTotals(items, scopeContext);
  const worksheet = XLSX.utils.json_to_sheet(appendTotalRow(rows, summary));
  const csvOutput = XLSX.utils.sheet_to_csv(worksheet);
  const blob = new Blob(["\\uFEFF" + csvOutput], {
    type: "text/csv;charset=utf-8;",
  });
  triggerDownload(blob, `${getTimestampName()}.csv`);
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
