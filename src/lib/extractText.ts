type ExtractedTextKind = 'txt' | 'pdf' | 'docx';

export interface ExtractedTextResult {
  kind: ExtractedTextKind;
  text: string;
}

type PdfTextItem = { str: string };

function isPdfTextItem(item: unknown): item is PdfTextItem {
  return (
    typeof item === 'object' &&
    item !== null &&
    'str' in item &&
    typeof (item as { str?: unknown }).str === 'string'
  );
}

async function extractTextFromPdf(file: File): Promise<string> {
  const pdfjs = await import('pdfjs-dist/build/pdf');

  // Configure worker for Vite/ESM builds
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString();

  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjs.getDocument({ data }).promise;

  const pages: string[] = [];
  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();

    // Preserve structure by tracking Y positions
    let currentY = -1;
    let currentLine = '';
    const pageLines: string[] = [];

    for (const item of content.items) {
      if (!isPdfTextItem(item)) continue;

      // Check if this is a new line (different Y position)
      const itemY = (item as any).transform?.[5] || 0;
      if (currentY !== -1 && Math.abs(itemY - currentY) > 2) {
        // Save current line and start new one
        if (currentLine.trim()) {
          pageLines.push(currentLine.trim());
        }
        currentLine = item.str;
      } else {
        // Continue current line
        currentLine += (currentLine && !currentLine.endsWith(' ') && !item.str.startsWith(' ') ? ' ' : '') + item.str;
      }
      currentY = itemY;
    }

    // Add final line
    if (currentLine.trim()) {
      pageLines.push(currentLine.trim());
    }

    // Join lines with proper paragraph detection
    const pageText = pageLines.join('\n').trim();
    if (pageText) pages.push(pageText);
  }

  // Clean up the extracted text
  let fullText = pages.join('\n\n');
  
  // Remove excessive whitespace while preserving structure
  fullText = fullText
    .replace(/[ \t]+/g, ' ')  // Multiple spaces/tabs to single space
    .replace(/\n{3,}/g, '\n\n')  // Max 2 consecutive newlines
    .trim();

  return fullText;
}

async function extractTextFromDocx(file: File): Promise<string> {
  const mammoth = await import('mammoth/mammoth.browser');
  const result = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
  return (result.value || '').trim();
}

async function extractTextFromTextFile(file: File): Promise<string> {
  return (await file.text()).trim();
}

export async function extractTextFromFile(file: File): Promise<ExtractedTextResult> {
  const ext = file.name.split('.').pop()?.toLowerCase();

  if (file.type === 'application/pdf' || ext === 'pdf') {
    return { kind: 'pdf', text: await extractTextFromPdf(file) };
  }

  if (
    file.type ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    ext === 'docx'
  ) {
    return { kind: 'docx', text: await extractTextFromDocx(file) };
  }

  if (file.type.startsWith('text/') || ext === 'txt') {
    return { kind: 'txt', text: await extractTextFromTextFile(file) };
  }

  if (ext === 'doc') {
    throw new Error('Legacy .doc files are not supported. Please upload .docx or .pdf.');
  }

  throw new Error('Unsupported file type. Please upload a .txt, .pdf, or .docx file.');
}
