/// <reference lib="webworker" />
addEventListener('message', async (event) => {
  const { file, id } = event.data as { file: File; id?: string };
  try {
    const arrayBuffer = await file.arrayBuffer();
    const hashBuffer = await crypto.subtle.digest('SHA-256', arrayBuffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    const hashHex = hashArray
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    postMessage({ id, hash: hashHex });
  } catch (err) {
    postMessage({ id, error: (err as any)?.message ?? 'hash error' });
  }
});
