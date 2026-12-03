import "server-only";
import fs from "node:fs";
import path from "node:path";

let cachedDataUri: string | null = null;

export function getCardBackdropDataUri(): string | null {
  if (cachedDataUri !== null) {
    return cachedDataUri || null;
  }
  try {
    const filePath = path.resolve(process.cwd(), "public", "illustrations", "autopsy-card-3d.webp");
    if (!fs.existsSync(filePath)) {
      cachedDataUri = "";
      return null;
    }
    const b64 = fs.readFileSync(filePath).toString("base64");
    cachedDataUri = `data:image/webp;base64,${b64}`;
    return cachedDataUri;
  } catch {
    cachedDataUri = "";
    return null;
  }
}
