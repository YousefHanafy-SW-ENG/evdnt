import { createReadStream } from 'node:fs';
import type { Transform } from 'node:stream';
import * as zlib from 'node:zlib';

/**
 * Yields the non-empty lines of a file without loading it whole. Not `node:readline`, which also
 * splits on U+2028 and U+2029; those are legal inside JSON strings.
 */
export async function* readLines(path: string): AsyncGenerator<string> {
  yield* readLinesFromStream(createReadStream(path, 'utf8'));
}

/** Whether this Node runtime supports built-in Zstandard decompression. */
export function supportsZstd(): boolean {
  return typeof (zlib as { createZstdDecompress?: unknown }).createZstdDecompress === 'function';
}

/** Yields the non-empty lines of a Zstandard-compressed `.jsonl.zst` file. */
export async function* readZstdLines(path: string): AsyncGenerator<string> {
  const create = (zlib as { createZstdDecompress?: () => Transform }).createZstdDecompress;
  if (typeof create !== 'function') {
    throw new Error('Zstandard decompression requires Node.js 22.15 or newer.');
  }
  const source = createReadStream(path);
  const decompress = create();
  // Forward read errors so the iterator rejects instead of leaving an unhandled stream error.
  source.on('error', (error) => decompress.destroy(error));
  const stream = source.pipe(decompress);
  stream.setEncoding('utf8');
  yield* readLinesFromStream(stream as AsyncIterable<string>);
}

async function* readLinesFromStream(stream: AsyncIterable<string | Buffer>): AsyncGenerator<string> {
  let rest = '';
  for await (const chunk of stream) {
    const lines = (rest + (typeof chunk === 'string' ? chunk : chunk.toString('utf8'))).split('\n');
    rest = lines.pop()!;
    for (const line of lines) if (line.trim()) yield line;
  }
  if (rest.trim()) yield rest;
}
