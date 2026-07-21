// Imports Fronts from the community "fillable" Dungeon World Fronts worksheet PDF.
//
// This worksheet has no bordered/visible fields, but it does carry a real (if oddly-named,
// auto-generated) AcroForm underneath -- Foundry already ships pdf.js (used by its own PDF
// journal pages) at the static route below, so we reuse that instead of shipping a copy.
//
// Field *names* aren't semantic (e.g. "Text401dv") and shift slightly between duplicated pages,
// so rather than match by name we classify each field by its position on the page: the sheet is a
// fixed two-column layout (NAME/Description header row, then CAST | STAKES, then two stacked
// Danger blocks per column, each Danger being name/type+impulse/impending-doom/5 portents). See
// the row/column bands below, reverse-engineered from example-front.pdf's actual field rects.
// A different community worksheet with a different layout would need its own band constants.
//
// Pages with zero form fields (e.g. this worksheet's "GM reference" pages) are skipped entirely.
// A Front page whose NAME field is empty (an untouched blank template page) is also skipped.

import { splitNameDescription } from "./fronts-import-shared.mjs";

const PDFJS_ROUTE = "scripts/pdfjs/build/pdf.mjs";
const PDFJS_WORKER_ROUTE = "scripts/pdfjs/build/pdf.worker.mjs";

const NAME_ROW_Y = 750; // above this: the NAME field itself
const HEADER_BAND_Y = 660; // between this and NAME_ROW_Y: the Description field
const CAST_STAKES_MIN_Y = 555; // between this and HEADER_BAND_Y: Cast (left) / Stakes (right)
const COLUMN_SPLIT_X = 280; // left-column fields end well before this; right-column fields start after
const EXPECTED_DANGERS_PER_COLUMN = 2; // the worksheet's documented layout: 2 stacked Danger blocks per column
const EXPECTED_PORTENTS_PER_DANGER = 5;

let pdfjsLibPromise = null;

function loadPdfJs() {
  pdfjsLibPromise ??= (async () => {
    const route = foundry.utils.getRoute(PDFJS_ROUTE);
    const pdfjsLib = await import(/* webpackIgnore: true */ route);
    pdfjsLib.GlobalWorkerOptions.workerSrc = foundry.utils.getRoute(PDFJS_WORKER_ROUTE);
    return pdfjsLib;
  })();
  return pdfjsLibPromise;
}

/** "Mass Destruction Weapon. Impulse: to be controlled or tamed" -> {type, impulse}. */
function splitTypeImpulse(raw) {
  const match = /^(.*?)\.\s*Impulse:\s*(.*)$/is.exec((raw || "").trim());
  if (match) return { type: match[1].trim(), impulse: match[2].trim() };
  return { type: (raw || "").trim(), impulse: "" };
}

/**
 * All Danger blocks in one column (left or right), sorted top-to-bottom, chunked 8 fields per
 * Danger. Also reports whether the column's field count/shape didn't match the worksheet's
 * documented layout (see the module header comment) -- a signal that a different or revised PDF
 * layout is being imported, distinct from the column simply being an unfilled blank template.
 */
function readDangerColumn(textFields, checkboxFields, isLeftColumn) {
  const inColumn = (field) =>
    field.rect[1] < CAST_STAKES_MIN_Y && (isLeftColumn ? field.rect[0] < COLUMN_SPLIT_X : field.rect[0] >= COLUMN_SPLIT_X);

  const textColumn = textFields.filter(inColumn).sort((a, b) => b.rect[1] - a.rect[1]);
  const checkboxColumn = checkboxFields.filter(inColumn).sort((a, b) => b.rect[1] - a.rect[1]);

  const dangers = [];
  let layoutWarning = Math.ceil(textColumn.length / 8) !== EXPECTED_DANGERS_PER_COLUMN;

  for (let i = 0; i * 8 < textColumn.length; i++) {
    const [nameField, typeField, doomField, ...portentFields] = textColumn.slice(i * 8, i * 8 + 8);
    if (!nameField || portentFields.length < EXPECTED_PORTENTS_PER_DANGER) {
      if (nameField) layoutWarning = true; // a real field group got cut short -- likely dropped data
      continue;
    }

    const name = (nameField.fieldValue || "").trim();
    const { type, impulse } = splitTypeImpulse(typeField?.fieldValue);
    const customDoom = (doomField?.fieldValue || "").trim();
    const doneFlags = checkboxColumn.slice(i * 5, i * 5 + 5);
    const portents = portentFields
      .map((field, index) => ({ text: (field.fieldValue || "").trim(), done: doneFlags[index]?.fieldValue === "Yes" }))
      .filter((p) => p.text);

    if (!name && !type && !impulse && !customDoom && !portents.length) continue; // blank template Danger
    dangers.push({ name, type, impulse, customDoom, portents });
  }
  return { dangers, layoutWarning };
}

/** Parses one Front page's AcroForm fields into the shared parsed-front shape, or null if blank. */
function parseFrontPage(annotations) {
  const textFields = annotations.filter((a) => a.fieldType === "Tx");
  const checkboxFields = annotations.filter((a) => a.fieldType === "Btn" && a.checkBox);

  const nameField = textFields.find((a) => a.rect[1] > NAME_ROW_Y);
  const name = (nameField?.fieldValue || "").trim();
  if (!name) return null;

  const descriptionField = textFields.find((a) => a.rect[1] <= NAME_ROW_Y && a.rect[1] > HEADER_BAND_Y);
  const description = (descriptionField?.fieldValue || "").trim();

  const castField = textFields.find(
    (a) => a.rect[1] >= CAST_STAKES_MIN_Y && a.rect[1] < HEADER_BAND_Y && a.rect[0] < COLUMN_SPLIT_X
  );
  const stakesField = textFields.find(
    (a) => a.rect[1] >= CAST_STAKES_MIN_Y && a.rect[1] < HEADER_BAND_Y && a.rect[0] >= COLUMN_SPLIT_X
  );

  const cast = (castField?.fieldValue || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map(splitNameDescription);
  const stakes = (stakesField?.fieldValue || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  const leftColumn = readDangerColumn(textFields, checkboxFields, true);
  const rightColumn = readDangerColumn(textFields, checkboxFields, false);
  const dangers = [...leftColumn.dangers, ...rightColumn.dangers];
  const layoutWarning = leftColumn.layoutWarning || rightColumn.layoutWarning;

  return { name, description, cast, stakes, dangers, layoutWarning };
}

/**
 * Parses a Fronts worksheet PDF into an array of parsed-front objects (see fronts-import-shared.mjs),
 * one per non-blank Front page found. Pages with no form fields (GM reference pages) are ignored.
 * @param {ArrayBuffer} arrayBuffer
 * @returns {Promise<object[]>}
 */
export async function parsePdfFronts(arrayBuffer) {
  const pdfjsLib = await loadPdfJs();
  const doc = await pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) }).promise;

  const fronts = [];
  for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
    const page = await doc.getPage(pageNumber);
    const annotations = await page.getAnnotations();
    if (!annotations.length) continue;
    const front = parseFrontPage(annotations);
    if (front) fronts.push(front);
  }
  return fronts;
}
