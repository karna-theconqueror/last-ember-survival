import fs from 'node:fs';

// Blender 5.3 exports linked alpha as BLEND; switch to MASK so alpha-tested
// foliage renders crisply without depth-sorting artefacts.
for (const name of ['jungle.glb', 'structures.glb']) {
  const p = `public/assets/amazon/${name}`;
  if (!fs.existsSync(p)) continue;
  const b = fs.readFileSync(p);
  const jsonLen = b.readUInt32LE(12);
  const j = JSON.parse(b.subarray(20, 20 + jsonLen).toString());
  for (const m of j.materials ?? []) {
    if (m.alphaMode === 'BLEND') {
      m.alphaMode = 'MASK';
      m.alphaCutoff = 0.42;
      m.doubleSided = true;
    }
  }
  let buf = Buffer.from(JSON.stringify(j));
  while (buf.length % 4) buf = Buffer.concat([buf, Buffer.from(' ')]);
  const bin = b.subarray(20 + jsonLen);
  const out = Buffer.alloc(20 + buf.length + bin.length);
  b.copy(out, 0, 0, 20);
  out.writeUInt32LE(buf.length, 12);
  buf.copy(out, 20);
  bin.copy(out, 20 + buf.length);
  fs.writeFileSync(p, out);
  console.log('patched', name);
}
