import { describe, expect, it } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import { createXlsx, parseCsv, readSheet } from './xlsx';

/** A compressed .xlsx as Excel writes it (checksums are not read). */
function xlsx(files: Record<string, string>): Blob {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [path, text] of Object.entries(files)) {
    const name = Buffer.from(path);
    const data = deflateRawSync(Buffer.from(text));
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    parts.push(local, name, data);
    directory.push(central, name);
    offset += 30 + name.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(offset, 16);
  return new Blob([Buffer.concat([...parts, ...directory, end])]);
}

const WORKBOOK = {
  'xl/workbook.xml':
    '<workbook><sheets><sheet name="A" sheetId="3" r:id="rId7"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels':
    '<Relationships><Relationship Id="rId1" Target="styles.xml"/><Relationship Id="rId7" Target="worksheets/sheet3.xml"/></Relationships>',
};

describe('readSheet', () => {
  it('reads shared, inline and formula text, numbers, gaps and empty rows of an Excel file', async () => {
    const rows = await readSheet(
      xlsx({
        ...WORKBOOK,
        'xl/sharedStrings.xml':
          '<sst><si><t>الاسم</t></si><si><r><t>آدم </t></r><r><t>علي &amp; ليلى</t></r></si></sst>',
        'xl/worksheets/sheet3.xml':
          '<worksheet><cols><col min="1" max="2"/></cols><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" s="1"/><c r="C1" t="inlineStr"><is><t>رقم</t></is></c></row><row r="3"><c r="A3" t="s"><v>1</v></c><c r="C3"><v>1.012345678E9</v></c><c r="D3" t="str"><f>A1</f><v>x</v></c></row></sheetData></worksheet>',
      }),
    );
    expect(rows).toEqual([['الاسم', '', 'رقم'], [], ['آدم علي & ليلى', '', '1012345678', 'x']]);
  });

  it('opens the ready sheet it makes', async () => {
    const options = { sheetName: 'اللاعيبة', rtl: true };
    expect(await readSheet(createXlsx(['اسم اللاعب', 'A & B'], [], options))).toEqual([
      ['اسم اللاعب', 'A & B'],
    ]);
    const rows = [
      ['آدم <علي>', '01012345678'],
      ['=1+1\u0001', ''],
    ];
    expect(await readSheet(createXlsx(['الاسم', 'الرقم'], rows, options))).toEqual([
      ['الاسم', 'الرقم'],
      ['آدم <علي>', '01012345678'],
      ['=1+1', ''],
    ]);
  });

  it('reads CSV in UTF-8 and in Windows Arabic, with commas, quotes and semicolons', async () => {
    expect(await readSheet(new Blob(['\ufeffالاسم,رقم\r\n"علي, آدم","قال ""نعم"""\r\n']))).toEqual([
      ['الاسم', 'رقم'],
      ['علي, آدم', 'قال "نعم"'],
    ]);
    // "علي" in windows-1256.
    expect(await readSheet(new Blob([new Uint8Array([0xda, 0xe1, 0xed, 0x3b, 0x31])]))).toEqual([
      ['علي', '1'],
    ]);
    expect(parseCsv('a\tb\n1\t2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('explains files it cannot read', { timeout: 30_000 }, async () => {
    const code = (file: Blob) => readSheet(file).catch((e: { code: string }) => e.code);
    expect(await code(new Blob([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])]))).toBe('OLD_EXCEL');
    expect(await code(new Blob([new Uint8Array([0x50, 0x4b, 3, 4])]))).toBe('UNREADABLE');
    expect(await code(new Blob([new Uint8Array(5 * 1024 * 1024 + 1)]))).toBe('TOO_LARGE');
    // A small file that unpacks to more than the limit.
    const huge = xlsx({ ...WORKBOOK, 'xl/worksheets/sheet3.xml': ' '.repeat(61 * 1024 * 1024) });
    expect(huge.size).toBeLessThan(1024 * 1024);
    expect(await code(huge)).toBe('TOO_LARGE');
  });
});
