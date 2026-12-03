import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

/**
 * A JSON file that survives api restarts (the demo stays consistent while the judges test it).
 * Writes are atomic (temporary file + rename), so a crash never leaves half a file.
 * Production keeps the same data in Postgres.
 */
export class JsonSnapshot<T> {
  constructor(private readonly file?: string) {}

  load(): T | undefined {
    if (!this.file || !existsSync(this.file)) return undefined;
    return JSON.parse(readFileSync(this.file, "utf-8")) as T;
  }

  save(value: T): void {
    if (!this.file) return;
    mkdirSync(path.dirname(this.file), { recursive: true });
    const temporary = `${this.file}.tmp`;
    writeFileSync(temporary, JSON.stringify(value, null, 2), "utf-8");
    renameSync(temporary, this.file);
  }
}
