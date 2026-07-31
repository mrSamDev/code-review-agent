export function repoHash(payload: Record<string, unknown>): string {
  const json = JSON.stringify(payload);
  let h = 0;
  for (let i = 0; i < json.length; i++) {
    h = ((h << 5) - h + json.charCodeAt(i)) | 0;
  }
  return String(Math.abs(h));
}
