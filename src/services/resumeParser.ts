import fs from "node:fs";
import path from "node:path";
import { getDocumentProxy, extractText } from "unpdf";
import mammoth from "mammoth";

export interface ExtractedResumeText {
  text: string;
  format: "pdf" | "docx" | "txt";
  pages?: number;
  wordCount: number;
  filename: string;
}

/**
 * Extracts and normalizes text cleanly from an uploaded PDF or DOCX resume.
 * Fulfills FR-AI-01: Document Parsing.
 */
export async function extractResumeText(filePath: string): Promise<ExtractedResumeText> {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Resume file not found at: ${filePath}`);
  }

  const filename = path.basename(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const fileBuffer = fs.readFileSync(filePath);

  let rawText = "";
  let detectedFormat: "pdf" | "docx" | "txt" = "txt";
  let numPages: number | undefined = undefined;

  if (ext === ".pdf") {
    detectedFormat = "pdf";
    try {
      const pdfProxy = await getDocumentProxy(new Uint8Array(fileBuffer));
      numPages = pdfProxy.numPages;
      const result = await extractText(pdfProxy, { mergePages: true });
      rawText = result.text || "";
    } catch (err: any) {
      throw new Error(`Failed to parse PDF document (${filename}): ${err.message}`);
    }
  } else if (ext === ".docx") {
    detectedFormat = "docx";
    try {
      const result = await mammoth.extractRawText({ buffer: fileBuffer });
      rawText = result.value || "";
    } catch (err: any) {
      throw new Error(`Failed to parse DOCX document (${filename}): ${err.message}`);
    }
  } else if (ext === ".txt" || ext === ".md") {
    detectedFormat = "txt";
    rawText = fileBuffer.toString("utf-8");
  } else {
    throw new Error(
      `Unsupported resume format "${ext}" for ${filename}. Supported formats are PDF (.pdf) and Word (.docx).`
    );
  }

  // Clean and normalize text
  const cleanedText = rawText
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "") // strip control chars
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  if (!cleanedText) {
    throw new Error(`Extracted text from ${filename} is empty. Ensure the document is not an image-only scan.`);
  }

  const wordCount = cleanedText.split(/\s+/).filter(Boolean).length;

  return {
    text: cleanedText,
    format: detectedFormat,
    pages: numPages,
    wordCount,
    filename,
  };
}

