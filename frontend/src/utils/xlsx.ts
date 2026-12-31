/*
 * The first sheet of an Excel (.xlsx) or CSV file as plain text cells, and a simple .xlsx to fill in. An .xlsx file is a
 * zip of XML files, which the browser can open by itself, so no spreadsheet library is needed for reading names and
 * phones. Formats, formulas (their last result is read) and other sheets are ignored.
 */

export type SheetRows = string[][];

export class SheetFileError extends Error {
  constructor(readonly code: 'OLD_EXCEL' | 'TOO_LARGE' | 'UNREADABLE') {
    super(code);
  }
}

const MAX_FILE_BYTES = 5 * 1024 * 1024;
/** A small zip can hold a huge file: stop unpacking here. */
const MAX_UNPACKED_BYTES = 60 * 1024 * 1024;
const MAX_COLUMNS = 100;

export async function readSheet(file: Blob): Promise<SheetRows> {
  if (file.size > MAX_FILE_BYTES) throw new SheetFileError('TOO_LARGE');
  const bytes = new Uint8Array(await file.arrayBuffer());
  try {
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) return await readXlsx(bytes);
    // The Excel 97-2003 format (.xls).
    if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new SheetFileError('OLD_EXCEL');
    return parseCsv(decodeText(bytes));
  } catch (err) {
    throw err instanceof SheetFileError ? err : new SheetFileError('UNREADABLE');
  }
}

// --- zip ---------------------------------------------------------------------------------------------------------

async function inflate(data: Uint8Array<ArrayBuffer>, budget: { left: number }) {
  const reader = new Blob([data])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'))
    .getReader();
  const parts: BlobPart[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    budget.left -= value.length;
    if (budget.left < 0) {
      await reader.cancel();
      throw new SheetFileError('TOO_LARGE');
    }
    parts.push(value as BlobPart);
  }
  return new Blob(parts).text();
}

/** The files of a zip, each read when it is asked for. */
function openZip(bytes: Uint8Array<ArrayBuffer>) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new SheetFileError('UNREADABLE');
  const files = new Map<string, { method: number; size: number; offset: number }>();
  let at = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0; n--) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new SheetFileError('UNREADABLE');
    const nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    files.set(name, {
      method: view.getUint16(at + 10, true),
      size: view.getUint32(at + 20, true),
      offset: view.getUint32(at + 42, true),
    });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  const budget = { left: MAX_UNPACKED_BYTES };
  return async (name: string): Promise<string | null> => {
    const f = files.get(name);
    if (!f) return null;
    const start =
      f.offset + 30 + view.getUint16(f.offset + 26, true) + view.getUint16(f.offset + 28, true);
    const data = bytes.subarray(start, start + f.size);
    if (f.method === 0) return new TextDecoder().decode(data);
    if (f.method !== 8) throw new SheetFileError('UNREADABLE');
    return inflate(data, budget);
  };
}

// --- xlsx --------------------------------------------------------------------------------------------------------

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function unescapeXml(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, name: string) => {
    if (name[0] !== '#') return ENTITIES[name] ?? all;
    const code =
      name[1]?.toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
}

/** Elements by name, with or without a namespace prefix: [attributes, content]. */
function* elements(xml: string, name: string): Generator<[string, string]> {
  const pattern = new RegExp(
    `<(?:\\w+:)?${name}(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${name}>)`,
    'g',
  );
  for (const m of xml.matchAll(pattern)) yield [m[1] ?? '', m[2] ?? ''];
}

const attribute = (attributes: string, name: string) =>
  unescapeXml(new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attributes)?.[1] ?? '');

/** The text of a cell or shared string; its parts can be formatted differently. Pronunciation hints are not text. */
function plainText(xml: string): string {
  const own = xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, '');
  return [...elements(own, 't')].map(([, text]) => unescapeXml(text)).join('');
}

function columnIndex(reference: string): number {
  let index = 0;
  for (const letter of /^[A-Z]+/.exec(reference)?.[0] ?? '') {
    index = index * 26 + letter.charCodeAt(0) - 64;
  }
  return index - 1;
}

async function firstSheetPath(read: (name: string) => Promise<string | null>): Promise<string> {
  const workbook = (await read('xl/workbook.xml')) ?? '';
  const links = (await read('xl/_rels/workbook.xml.rels')) ?? '';
  const id = attribute([...elements(workbook, 'sheet')][0]?.[0] ?? '', '(?:\\w+:)?id');
  const link = [...elements(links, 'Relationship')].find(([a]) => attribute(a, 'Id') === id);
  const target = link ? attribute(link[0], 'Target') : 'worksheets/sheet1.xml';
  return target.startsWith('/') ? target.slice(1) : `xl/${target}`;
}

async function readXlsx(bytes: Uint8Array<ArrayBuffer>): Promise<SheetRows> {
  const read = openZip(bytes);
  const sheet = await read(await firstSheetPath(read));
  if (sheet === null) throw new SheetFileError('UNREADABLE');
  const shared = [...elements((await read('xl/sharedStrings.xml')) ?? '', 'si')].map(([, xml]) =>
    plainText(xml),
  );
  const rows: SheetRows = [];
  for (const [rowAttributes, cells] of elements(sheet, 'row')) {
    // Empty rows are not in the file: keep the numbers the user sees in Excel.
    const number = Number(attribute(rowAttributes, 'r')) || rows.length + 1;
    if (number > 1_048_576) throw new SheetFileError('UNREADABLE');
    while (rows.length < number - 1) rows.push([]);
    const row: string[] = [];
    for (const [cellAttributes, content] of elements(cells, 'c')) {
      const reference = attribute(cellAttributes, 'r');
      const column = reference ? columnIndex(reference) : row.length;
      if (column < 0 || column >= MAX_COLUMNS) continue;
      const type = attribute(cellAttributes, 't');
      const value = unescapeXml([...elements(content, 'v')][0]?.[1] ?? '');
      let text = value;
      if (type === 's') text = shared[Number(value)] ?? '';
      else if (type === 'inlineStr') text = plainText(content);
      else if (type === 'e') text = '';
      // A long number can be stored as 1.012345678E9.
      else if (type !== 'str' && /e/i.test(value)) text = String(Number(value));
      while (row.length < column) row.push('');
      row[column] = text.trim();
    }
    rows.push(row);
  }
  return rows;
}

// --- csv ---------------------------------------------------------------------------------------------------------

/** Excel saves "CSV" in the Windows Arabic encoding unless UTF-8 is chosen. */
function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1256').decode(bytes);
  }
}

export function parseCsv(text: string): SheetRows {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const count = (separator: string) => firstLine.split(separator).length;
  const separator = [',', ';', '\t'].reduce((a, b) => (count(b) > count(a) ? b : a));
  const rows: SheetRows = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const endCell = () => {
    row.push(cell.trim());
    cell = '';
  };
  const endRow = () => {
    endCell();
    rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"' && cell.trim() === '') {
      cell = '';
      quoted = true;
    } else if (c === separator) endCell();
    else if (c === '\n') endRow();
    else cell += c;
  }
  if (cell || row.length > 0) endRow();
  return rows;
}

// --- a sheet to fill in ------------------------------------------------------------------------------------------

function crc32(data: Uint8Array): number {
  let crc = ~0;
  for (const byte of data) {
    crc ^= byte;
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
}

const escapeXml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A zip without compression. */
function zip(files: Record<string, string>): Blob {
  const encoder = new TextEncoder();
  const parts: BlobPart[] = [];
  const directory: BlobPart[] = [];
  let offset = 0;
  let directorySize = 0;
  const header = (size: number, fields: Array<[at: number, value: number, bytes: 2 | 4]>) => {
    const view = new DataView(new ArrayBuffer(size));
    for (const [at, value, bytes] of fields) {
      if (bytes === 4) view.setUint32(at, value, true);
      else view.setUint16(at, value, true);
    }
    return view.buffer;
  };
  for (const [path, text] of Object.entries(files)) {
    const name = encoder.encode(path);
    const data = encoder.encode(text);
    // Version, then 1980-01-01 as the date; the same fields in both headers.
    const common = (at: number): Array<[number, number, 2 | 4]> => [
      [at, 20, 2],
      [at + 8, 0x21, 2],
      [at + 10, crc32(data), 4],
      [at + 14, data.length, 4],
      [at + 18, data.length, 4],
      [at + 22, name.length, 2],
    ];
    parts.push(header(30, [[0, 0x04034b50, 4], ...common(4)]), name, data);
    directory.push(
      header(46, [[0, 0x02014b50, 4], [4, 20, 2], ...common(6), [42, offset, 4]]),
      name,
    );
    offset += 30 + name.length + data.length;
    directorySize += 46 + name.length;
  }
  const count = Object.keys(files).length;
  const end = header(22, [
    [0, 0x06054b50, 4],
    [8, count, 2],
    [10, count, 2],
    [12, directorySize, 4],
    [16, offset, 4],
  ]);
  return new Blob([...parts, ...directory, end], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/** Characters XML does not allow, even escaped: Excel refuses a file that has one. */
// eslint-disable-next-line no-control-regex
const NOT_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g;

/**
 * A sheet with these column titles and rows (none: a sheet to fill in). Every column is text, so Excel keeps the zero a
 * phone starts with, and a cell is never run as a formula.
 */
export function createXlsx(
  titles: string[],
  rows: readonly (readonly string[])[],
  options: { sheetName: string; rtl: boolean },
): Blob {
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const packages = 'http://schemas.openxmlformats.org/package/2006';
  const types = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  const row = (cells: readonly string[], number: number, style: number) =>
    `<row r="${number}">${cells
      .map(
        (t) =>
          `<c s="${style}" t="inlineStr"><is><t>${escapeXml(t.replace(NOT_XML, ''))}</t></is></c>`,
      )
      .join('')}</row>`;
  const sheetRows = [row(titles, 1, 2), ...rows.map((cells, i) => row(cells, i + 2, 1))].join('');
  return zip({
    '[Content_Types].xml': `${xml}<Types xmlns="${packages}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${types}.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${types}.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="${types}.styles+xml"/></Types>`,
    '_rels/.rels': `${xml}<Relationships xmlns="${packages}/relationships"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${xml}<workbook xmlns="${main}" xmlns:r="${office}"><sheets><sheet name="${escapeXml(options.sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${xml}<Relationships xmlns="${packages}/relationships"><Relationship Id="rId1" Type="${office}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${office}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `${xml}<styleSheet xmlns="${main}"><fonts count="2"><font><sz val="11"/><name val="Arial"/></font><font><b/><sz val="11"/><name val="Arial"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf/><xf numFmtId="49" applyNumberFormat="1"/><xf numFmtId="49" fontId="1" applyNumberFormat="1" applyFont="1"/></cellXfs></styleSheet>`,
    'xl/worksheets/sheet1.xml': `${xml}<worksheet xmlns="${main}"><sheetViews><sheetView${options.rtl ? ' rightToLeft="1"' : ''} workbookViewId="0"/></sheetViews><cols><col min="1" max="${titles.length}" width="24" style="1" customWidth="1"/></cols><sheetData>${sheetRows}</sheetData></worksheet>`,
  });
}

/** Saves a file the page made. */
export function downloadFile(file: Blob, name: string): void {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
