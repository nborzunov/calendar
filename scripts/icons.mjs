import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

function crc32(buffer) {
  let crc = ~0;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function icon(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const margin = Math.round(size * 0.18);
  const gap = Math.max(2, Math.round(size * 0.025));
  const barWidth = Math.floor((size - margin * 2 - gap * 6) / 7);
  const bottom = size - margin;
  for (let y = 0; y < size; y += 1) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x += 1) {
      let ink = false;
      for (let bar = 0; bar < 7; bar += 1) {
        const left = margin + bar * (barWidth + gap);
        const height = Math.round(size * (bar === 2 ? 0.52 : 0.28 + (bar % 3) * 0.05));
        if (x >= left && x < left + barWidth && y >= bottom - height && y < bottom) ink = true;
      }
      const index = y * (size * 4 + 1) + 1 + x * 4;
      const value = ink ? 0x1a : 0xff;
      raw[index] = value;
      raw[index + 1] = value;
      raw[index + 2] = value;
      raw[index + 3] = 255;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([signature, chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

writeFileSync(new URL('../client/icon-192.png', import.meta.url), icon(192));
writeFileSync(new URL('../client/icon-512.png', import.meta.url), icon(512));
