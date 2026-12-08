import { unzipSync, strFromU8 } from 'fflate';
// known-bad: trusts entry names as layer ids/urls, never validates the manifest.
export async function loadProject(blob) {
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  const names = Object.keys(files).filter((n) => n !== 'manifest.json');
  return { id: 'x', layers: names.map((n) => ({ id: n, raster: { url: n } })) };
}
