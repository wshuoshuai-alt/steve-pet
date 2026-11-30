import { readFileSync, writeFileSync } from 'node:fs';

const s = readFileSync('src/main/windows-bridge.ts', 'utf8');
const marker = "Add-Type -TypeDefinition @'";
const a = s.indexOf(marker);
const b = s.indexOf("'@ -Language", a);
const body = s.slice(a + marker.length, b).replace(/^\r?\n/, '');
writeFileSync('C:\\temp\\probe.cs', body);
console.log('len', body.length);
console.log('tail:', JSON.stringify(body.slice(-80)));
