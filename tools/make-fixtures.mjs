// Generates test PDFs into tools/fixtures/ for exercising the viewer and
// export engine. Requires pdf-lib: run with
//   npm exec --package=pdf-lib -- node tools/make-fixtures.mjs
// or from any directory that has pdf-lib installed.
import { PDFDocument, StandardFonts, rgb, degrees } from 'pdf-lib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
mkdirSync(OUT, { recursive: true });

function decorate(page, font, label) {
  const { width, height } = page.getSize();
  page.drawRectangle({
    x: 20, y: 20, width: width - 40, height: height - 40,
    borderColor: rgb(0.7, 0.7, 0.8), borderWidth: 1,
  });
  page.drawText(label, { x: 40, y: height - 60, size: 24, font, color: rgb(0.1, 0.1, 0.3) });
  for (let i = 0; i < 18; i++) {
    page.drawText(`Line ${i + 1}: the quick brown fox jumps over the lazy dog ${i + 1}`, {
      x: 40, y: height - 100 - i * 22, size: 11, font, color: rgb(0.2, 0.2, 0.2),
    });
  }
}

// Plain 12-page letter document
{
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let n = 1; n <= 12; n++) {
    decorate(doc.addPage([612, 792]), font, `Sample document — page ${n} of 12`);
  }
  writeFileSync(join(OUT, 'sample.pdf'), await doc.save());
}

// CropBox smaller than MediaBox (crop inset 36pt on every side)
{
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let n = 1; n <= 3; n++) {
    const page = doc.addPage([612, 792]);
    decorate(page, font, `CropBox test — page ${n}`);
    page.setCropBox(36, 36, 612 - 72, 792 - 72);
  }
  writeFileSync(join(OUT, 'cropbox.pdf'), await doc.save());
}

// Rotated pages: /Rotate 90 and 270
{
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const rot of [90, 270]) {
    const page = doc.addPage([612, 792]);
    decorate(page, font, `Rotated page (/Rotate ${rot})`);
    page.setRotation(degrees(rot));
  }
  writeFileSync(join(OUT, 'rotated.pdf'), await doc.save());
}

console.log('fixtures written to', OUT);
