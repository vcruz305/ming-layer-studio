import { unzipSync, strFromU8 } from 'fflate';
// Validation stub (reference checker, NOT product code): rejects unsafe names, allows only the real project entries,
// parses project.json strictly. Mirrors the real loader's messages so the corpus expectations apply.
const safe = (n) => !(n.startsWith('/') || n.includes('\\') || n.includes('\0') || /^[A-Za-z]:/.test(n) || n.split('/').some((s) => s === '..' || s === '.' || s === ''));
const allowed = (n) => n === 'project.json' || /^rasters\/(source|composite|layer-\d{4,})\.(png|jpg|webp|bin)$/.test(n) || /^vectors\/layer-\d{4,}\.markup$/.test(n);
export async function loadProject(blob) {
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()), {
    filter: (f) => {
      if (!safe(f.name)) throw new Error('Unsafe path in archive: ' + JSON.stringify(f.name));
      if (!allowed(f.name)) throw new Error('Unexpected entry in archive: ' + f.name);
      return true;
    },
  });
  if (!files['project.json']) throw new Error('project.json is missing');
  let m;
  try { m = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(files['project.json'])); }
  catch { throw new Error('project.json is not valid JSON'); }
  if (m.format !== 'mls-project') throw new Error('Not a Ming Layer Studio project');
  return { id: m.doc.id, layers: m.doc.layers ?? [] };
}
