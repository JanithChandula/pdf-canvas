import { PDFDocument, StandardFonts, rgb } from '../libs/pdf-lib.esm.min.js';
import { drawVideoGuides } from './notebook-guide.js';

// This is a bundled, disposable example, never a saved capture destination.
// All source material below is original illustrative content; no network or
// account access is needed to explore it.
export const SAMPLE_NOTEBOOK = Object.freeze({
  id: 'sample',
  title: 'Learning lab · Example notebook',
  description: 'A YouTube capture guide, slide scanning, PDF reading and editable study notes.',
  captures: 1,
  pages: 5,
  sample: true,
});

const INK = '#1e314a';
const BLUE = '#315dd8';
const color = hex => rgb(...hex.slice(1).match(/../g).map(value => parseInt(value, 16) / 255));
const pageData = () => ({ mL: 0, mR: 0, strokes: [], arrows: [], boxes: [], images: [], highlights: [], notes: [] });
const note = (id, x, y, w, text, extra = {}) => ({ id, x, y, w, text, size: 13, color: INK, ...extra });

export async function createSampleNotebook() {
  const pdf = await PDFDocument.create();
  pdf.setTitle(SAMPLE_NOTEBOOK.title);
  pdf.setAuthor('SidePDF');
  pdf.setSubject('Original illustrative notebook for exploring SidePDF');
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const text = (page, value, x, y, size = 12, fill = INK, weight = false) =>
    page.drawText(value, { x, y, size, font: weight ? bold : font, color: color(fill) });
  const rect = (page, x, y, width, height, fill, border) =>
    page.drawRectangle({ x, y, width, height, color: color(fill), ...(border ? { borderColor: color(border), borderWidth: 1 } : {}) });
  const frame = (number, title, subtitle, kind) => {
    const page = pdf.addPage([720, 540]);
    rect(page, 0, 0, 720, 540, '#ffffff');
    text(page, 'LEARNING LAB  /  EXAMPLE NOTEBOOK', 36, 509, 9, '#68788f', true);
    text(page, `${String(number).padStart(2,'0')} / ${String(SAMPLE_NOTEBOOK.pages).padStart(2,'0')}`, 638, 509, 9, '#68788f');
    text(page, title, 36, 472, 25, INK, true);
    text(page, subtitle, 36, 448, 12, '#68788f');
    page.drawLine({ start: { x: 36, y: 34 }, end: { x: 684, y: 34 }, thickness: .6, color: color('#dce4ef') });
    text(page, kind + '  |  Original illustrative sample content', 36, 19, 9, '#68788f');
    return page;
  };

  drawVideoGuides({frame,text,rect,color,font,bold});

  const reading = frame(4, 'Bring the reading into the same place', 'This page represents a PDF added to the notebook.', 'PDF READING');
  rect(reading, 36, 178, 432, 237, '#f5f8fd');
  text(reading, 'LEARNING FIELD GUIDE', 54, 389, 9, '#68788f', true);
  text(reading, 'Make room for your own explanation', 54, 361, 16, INK, true);
  const lines = [
    'After watching or reading, close the source for a moment.',
    'Write what you remember in your own words.',
    'Then reopen the source and look for the missing pieces.',
    '',
    'A useful review note contains both an idea and a question.',
    'Use the question as a starting point for your next session.',
  ];
  lines.forEach((line, index) => text(reading, line, 54, 330 - index * 22, 12));
  text(reading, 'MY CONNECTION', 500, 389, 9, BLUE, true);
  text(reading, 'Source: Learning field guide (sample).pdf, page 1', 36, 148, 10, '#68788f');

  const plan = frame(5, 'Make the next session easier to start', 'Your own notes and a reusable Cornell margin, ready for review.', 'PERSONAL NOTES');
  rect(plan, 36, 334, 648, 82, '#eef4ff');
  text(plan, 'MY NEXT REVIEW', 54, 391, 9, BLUE, true);
  text(plan, 'One idea. One question. One small next step.', 54, 363, 19, INK, true);
  text(plan, 'EDITABLE NOTES', 36, 307, 9, '#68788f', true);

  const doc = {
    editableProject: true,
    pages: Object.fromEntries(Array.from({length:SAMPLE_NOTEBOOK.pages},(_,i)=>[String(i+1),pageData()])),
    inserts: [],
    bookmarks: [
      { id: 'sample-bookmark-video', key: '1', title: 'YouTube: find the camera and slides icons' },
      { id: 'sample-bookmark-scan', key: '2', title: 'Scan and review video slides' },
      { id: 'sample-bookmark-edit', key: '3', title: 'Annotate a captured moment' },
      { id: 'sample-bookmark-reading', key: '4', title: 'PDF reading · Field guide' },
      { id: 'sample-bookmark-plan', key: '5', title: 'My review plan' },
    ],
    sourcePages: { '4': { name: 'Learning field guide (sample).pdf', page: 1 } },
    videoCaptureIds: [],
    videoSources: {},
  };
  doc.pages['1'].notes.push(note('sample-video-note',42,54,624,
    'My first capture will be a useful idea I want to explain in my own words.',{size:11}));
  doc.pages['2'].notes.push(note('sample-slide-note',42,54,624,
    'I would keep slides that explain the key idea, a worked example and a summary.',{size:11}));
  doc.pages['3'].notes.push(note('sample-capture-practice',42,59,624,
    'Try it: replace this line with a takeaway from a recent video.',{size:11}));
  doc.pages['4'].highlights.push({ id: 'sample-reading-highlight', color: '#fde68a', rects: [[52, 305, 304, 15]] });
  doc.pages['4'].notes.push(note('sample-reading-note', 500, 365, 172,
    'This connects to the video: capture the key idea, then add my own explanation.\n\nKeep the question with its source.', { size: 12 }));
  doc.pages['4'].arrows.push({ id: 'sample-connection-arrow', x1: 488, y1: 314, x2: 444, y2: 314, color: BLUE, size: 1.8 });
  doc.pages['4'].notes.push(note('sample-reading-summary', 42, 117, 624,
    'My summary: a useful notebook brings the source and my thinking together.', { color: BLUE, size: 14 }));
  doc.pages['5'].mR = .4;
  doc.pages['5'].layout = { type: 'cornell', spacing: 24, color: '#d5e0f1', lineWidth: .5, mL: 0, mR: .4 };
  doc.pages['5'].notes.push(
    note('sample-review-plan', 42, 282, 616,
      '1. Explain the watch / recall / review cycle in my own words.\n\n2. Check the PDF reading for anything I missed.\n\n3. Write one question for the next session.', { size: 15 }),
    note('sample-try-editing', 42, 114, 616,
      'Try it: change this note, move it, or add your own drawing.\nThe example resets when you reopen it.', { size: 12, color: '#68788f' }),
    note('sample-cornell-cues', 746, 503, 242,
      'REVIEW CUES\n\nWhat did I learn?\n\nWhat is still unclear?\n\nWhat will I try next?', { size: 13, color: BLUE }),
  );
  doc.pages['5'].strokes.push({ id: 'sample-ink', size: 2, color: '#315dd8', points: [[43, 152, .6], [50, 145, .7], [68, 166, .6]] });

  return { bytes: await pdf.save(), doc, images: new Map() };
}
