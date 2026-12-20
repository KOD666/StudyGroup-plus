export async function runTesseractOcr(imageBytes: Uint8Array): Promise<string> {
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("eng");
  try {
    const result = await worker.recognize(Buffer.from(imageBytes));
    return result.data.text.trim();
  } finally {
    await worker.terminate();
  }
}
