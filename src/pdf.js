// Reads a PDF in the browser (or Node) and returns words with positions.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import * as worker from 'pdfjs-dist/legacy/build/pdf.worker.mjs';

// Run pdf.js on the main thread so the app works as one file with no network access.
globalThis.pdfjsWorker = worker;

/** askPassword(wrongBefore) resolves to a password, or null to cancel. */
export async function readPdf(data, askPassword) {
  const task = pdfjs.getDocument({ data, verbosity: 0, useSystemFonts: true });
  let cancelled = false;
  task.onPassword = async (update, reason) => {
    const pw = askPassword ? await askPassword(reason === pdfjs.PasswordResponses.INCORRECT_PASSWORD) : null;
    if (pw == null) {
      cancelled = true;
      task.destroy();
    } else update(pw);
  };
  let doc;
  try {
    doc = await task.promise;
  } catch (e) {
    if (cancelled) throw Object.assign(new Error('Password needed'), { code: 'cancelled' });
    throw e;
  }
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const viewport = page.getViewport({ scale: 1 });
    const { items } = await page.getTextContent();
    pages.push({ words: toWords(items, viewport.transform) });
    page.cleanup();
  }
  await task.destroy();
  return pages;
}

function toWords(items, vt) {
  const words = [];
  let last = null;
  let open = false; // the previous item ended without a space
  for (const it of items) {
    if (!it.str) continue;
    const t = pdfjs.Util.transform(vt, it.transform);
    const h = Math.hypot(t[2], t[3]) || it.height;
    if (!h || Math.abs(t[1]) > 0.2 * h) continue; // rotated margin text
    const x = t[4];
    const y = t[5];
    const per = it.width / it.str.length;
    const parts = it.str.matchAll(/\S+/g);
    let first = true;
    for (const p of parts) {
      const w = { s: p[0], x0: x + p.index * per, x1: x + (p.index + p[0].length) * per, y, h };
      const gap = last ? w.x0 - last.x1 : 0;
      if (first && open && p.index === 0 && Math.abs(last.y - y) < 0.2 * h && gap > -0.3 * h && gap < 0.12 * h) {
        last.s += w.s;
        last.x1 = w.x1;
      } else {
        words.push(w);
        last = w;
      }
      first = false;
    }
    open = !/\s$/.test(it.str) && !!last;
  }
  return words;
}
