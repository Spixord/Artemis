/// <reference lib="webworker" />

type HashItem = {
  id: string;
  buffer: ArrayBuffer;
  mime?: string;
  kind?: 'image' | 'attribute' | 'index';
};

type ChunkItem = {
  id: string;
  chunk: ArrayBuffer;
  chunkIndex: number;
  totalChunks: number;
  mime?: string;
  kind?: 'image' | 'attribute' | 'index';
};

type RequestMsg =
  | { type: 'hash'; items: HashItem[] }
  | { type: 'hash-chunked'; items: ChunkItem[] }
  | { type: 'canonicalize'; data: any };

type ResponseMsg =
  | { type: 'result'; results: { id: string; sha: string }[] }
  | { type: 'canonical'; result: any }
  | { type: 'error'; error: string };

const CHUNK_SIZE = 1024 * 1024; // 1MB
const pendingHashes = new Map<
  string,
  { chunks: ArrayBuffer[]; totalChunks: number }
>();

const hexLookup = Array.from({ length: 256 }, (_, i) =>
  i.toString(16).padStart(2, '0'),
);

const toHex = (buf: ArrayBuffer): string => {
  const u = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < u.length; i++) s += hexLookup[u[i]];
  return s;
};

const hashLargeBuffer = async (buffer: ArrayBuffer): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return toHex(digest);
};

/**
 * Fixed iterative canonicalization that preserves data structure
 */
const canonicalizeIterative = (input: any): any => {
  const transientKeys = new Set([
    'matrixWorld',
    'modelViewMatrix',
    '__cached',
    'matrix',
    'matrixAutoUpdate',
    'frustumCulled',
  ]);

  // Handle primitives and nulls
  if (input === null || input === undefined) return input;
  const inputType = typeof input;
  if (
    inputType === 'number' ||
    inputType === 'string' ||
    inputType === 'boolean'
  ) {
    return input;
  }
  if (input instanceof ArrayBuffer || input instanceof Blob) return null;

  // Use a simpler recursive approach with explicit stack management for deep objects
  const processNode = (node: any, depth = 0): any => {
    // Prevent infinite recursion on very deep objects
    if (depth > 1000) return null;

    if (node === null || node === undefined) return node;

    const nodeType = typeof node;
    if (
      nodeType === 'number' ||
      nodeType === 'string' ||
      nodeType === 'boolean'
    ) {
      return node;
    }

    if (node instanceof ArrayBuffer || node instanceof Blob) return null;

    if (Array.isArray(node)) {
      const result: any[] = [];
      for (let i = 0; i < node.length; i++) {
        const processed = processNode(node[i], depth + 1);
        if (processed !== null && processed !== undefined) {
          result.push(processed);
        }
      }
      return result;
    }

    if (nodeType === 'object') {
      // Skip viewport-only objects
      if (node.userData && node.userData['__viewport'] === true) {
        return null;
      }

      const result: any = {};
      const keys = Object.keys(node)
        .filter((k) => !transientKeys.has(k))
        .sort();

      for (const key of keys) {
        const processed = processNode(node[key], depth + 1);
        if (processed !== null && processed !== undefined) {
          result[key] = processed;
        }
      }

      return result;
    }

    return node;
  };

  return processNode(input);
};

self.addEventListener('message', async (ev: MessageEvent<RequestMsg>) => {
  try {
    const data = ev.data;
    if (!data) return;

    switch (data.type) {
      case 'hash': {
        const items = data.items || [];
        const results: { id: string; sha: string }[] = [];
        const BATCH_SIZE = 10;

        for (let i = 0; i < items.length; i += BATCH_SIZE) {
          const batch = items.slice(i, i + BATCH_SIZE);
          for (const item of batch) {
            const sha =
              item.buffer.byteLength > CHUNK_SIZE
                ? await hashLargeBuffer(item.buffer)
                : toHex(await crypto.subtle.digest('SHA-256', item.buffer));
            results.push({ id: item.id, sha });
          }

          // Yield control periodically
          if (i + BATCH_SIZE < items.length) {
            await new Promise((r) => setTimeout(r, 0));
          }
        }

        (self as any).postMessage({ type: 'result', results } as ResponseMsg);
        break;
      }

      case 'hash-chunked': {
        const items = data.items || [];

        for (const item of items) {
          const key = item.id;
          let entry = pendingHashes.get(key);

          if (!entry) {
            entry = {
              chunks: new Array(item.totalChunks),
              totalChunks: item.totalChunks,
            };
            pendingHashes.set(key, entry);
          }

          entry.chunks[item.chunkIndex] = item.chunk;

          const complete = entry.chunks.every((c) => c !== undefined);
          if (complete) {
            const totalLength = entry.chunks.reduce(
              (s, c) => s + c.byteLength,
              0,
            );
            const combined = new ArrayBuffer(totalLength);
            const view = new Uint8Array(combined);

            let offset = 0;
            for (const chunk of entry.chunks) {
              view.set(new Uint8Array(chunk), offset);
              offset += chunk.byteLength;
            }

            const sha = await hashLargeBuffer(combined);
            pendingHashes.delete(key);

            (self as any).postMessage({
              type: 'result',
              results: [{ id: key, sha }],
            } as ResponseMsg);
          }
        }
        break;
      }

      case 'canonicalize': {
        const result = canonicalizeIterative(data.data);
        (self as any).postMessage({ type: 'canonical', result } as ResponseMsg);
        break;
      }
    }
  } catch (err) {
    (self as any).postMessage({
      type: 'error',
      error: String(err),
    } as ResponseMsg);
  }
});

export {};
