// Pure TypeScript ISO/IEC 18004 Byte-Mode QR Code Encoder (ECC Level M) -> Inline SVG

interface VersionSpec {
  version: number;
  g1Count: number;
  g1DataCw: number;
  g2Count: number;
  g2DataCw: number;
  eccPerBlock: number;
  align: readonly number[];
}

const VERSION_SPECS_M: readonly VersionSpec[] = [
  { version: 1, g1Count: 1, g1DataCw: 16, g2Count: 0, g2DataCw: 0, eccPerBlock: 10, align: [] },
  { version: 2, g1Count: 1, g1DataCw: 28, g2Count: 0, g2DataCw: 0, eccPerBlock: 16, align: [6, 18] },
  { version: 3, g1Count: 1, g1DataCw: 44, g2Count: 0, g2DataCw: 0, eccPerBlock: 26, align: [6, 22] },
  { version: 4, g1Count: 2, g1DataCw: 32, g2Count: 0, g2DataCw: 0, eccPerBlock: 18, align: [6, 26] },
  { version: 5, g1Count: 2, g1DataCw: 43, g2Count: 0, g2DataCw: 0, eccPerBlock: 24, align: [6, 30] },
  { version: 6, g1Count: 4, g1DataCw: 27, g2Count: 0, g2DataCw: 0, eccPerBlock: 16, align: [6, 34] },
  { version: 7, g1Count: 4, g1DataCw: 31, g2Count: 0, g2DataCw: 0, eccPerBlock: 18, align: [6, 22, 38] },
  { version: 8, g1Count: 2, g1DataCw: 38, g2Count: 2, g2DataCw: 39, eccPerBlock: 22, align: [6, 24, 42] },
  { version: 9, g1Count: 3, g1DataCw: 36, g2Count: 2, g2DataCw: 37, eccPerBlock: 22, align: [6, 26, 46] },
  { version: 10, g1Count: 4, g1DataCw: 43, g2Count: 1, g2DataCw: 44, eccPerBlock: 26, align: [6, 28, 50] },
  { version: 11, g1Count: 1, g1DataCw: 50, g2Count: 4, g2DataCw: 51, eccPerBlock: 30, align: [6, 30, 54] },
  { version: 12, g1Count: 6, g1DataCw: 36, g2Count: 2, g2DataCw: 37, eccPerBlock: 22, align: [6, 32, 58] },
  { version: 13, g1Count: 8, g1DataCw: 37, g2Count: 1, g2DataCw: 38, eccPerBlock: 22, align: [6, 34, 62] },
  { version: 14, g1Count: 4, g1DataCw: 40, g2Count: 5, g2DataCw: 41, eccPerBlock: 24, align: [6, 26, 46, 66] },
  { version: 15, g1Count: 5, g1DataCw: 41, g2Count: 5, g2DataCw: 42, eccPerBlock: 24, align: [6, 26, 48, 70] },
  { version: 16, g1Count: 7, g1DataCw: 45, g2Count: 3, g2DataCw: 46, eccPerBlock: 28, align: [6, 26, 50, 74] },
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) {
      x ^= 0x11d;
    }
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255] ?? 0;
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[((GF_LOG[a] ?? 0) + (GF_LOG[b] ?? 0)) % 255] ?? 0;
}

function buildGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i] ?? 1;
    for (let j = 0; j < poly.length; j += 1) {
      next[j] = (next[j] ?? 0) ^ (poly[j] ?? 0);
      next[j + 1] = (next[j + 1] ?? 0) ^ gfMul(poly[j] ?? 0, factor);
    }
    poly = next;
  }
  return poly;
}

function computeRsEcc(data: readonly number[], eccCount: number): number[] {
  const gen = buildGeneratorPoly(eccCount);
  const work = new Uint8Array(data.length + eccCount);
  work.set(data, 0);
  for (let i = 0; i < data.length; i += 1) {
    const coef = work[i] ?? 0;
    if (coef !== 0) {
      for (let j = 1; j < gen.length; j += 1) {
        work[i + j] = (work[i + j] ?? 0) ^ gfMul(gen[j] ?? 0, coef);
      }
    }
  }
  return Array.from(work.subarray(data.length));
}

function pickVersion(byteLen: number): VersionSpec {
  for (const spec of VERSION_SPECS_M) {
    const totalDataCw = spec.g1Count * spec.g1DataCw + spec.g2Count * spec.g2DataCw;
    const countBits = spec.version >= 10 ? 16 : 8;
    const maxBytes = Math.floor((totalDataCw * 8 - 4 - countBits) / 8);
    if (byteLen <= maxBytes) {
      return spec;
    }
  }
  throw new Error(`QR payload (${byteLen} bytes) exceeds maximum supported Version 16 capacity`);
}

function encodeDataCodewords(bytes: Uint8Array, spec: VersionSpec): number[] {
  const totalDataCw = spec.g1Count * spec.g1DataCw + spec.g2Count * spec.g2DataCw;
  const totalBits = totalDataCw * 8;
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i -= 1) {
      bits.push((val >>> i) & 1);
    }
  };

  pushBits(0b0100, 4); // Byte mode indicator
  pushBits(bytes.length, spec.version >= 10 ? 16 : 8);
  for (const b of bytes) {
    pushBits(b, 8);
  }
  const termBits = Math.min(4, totalBits - bits.length);
  for (let i = 0; i < termBits; i += 1) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let cw = 0;
    for (let j = 0; j < 8; j += 1) {
      cw = (cw << 1) | (bits[i + j] ?? 0);
    }
    codewords.push(cw);
  }
  let padIdx = 0;
  while (codewords.length < totalDataCw) {
    codewords.push(padIdx % 2 === 0 ? 0xec : 0x11);
    padIdx += 1;
  }
  return codewords;
}

function interleaveCodewords(dataCw: readonly number[], spec: VersionSpec): number[] {
  const dataBlocks: number[][] = [];
  const eccBlocks: number[][] = [];
  let cursor = 0;

  for (let i = 0; i < spec.g1Count; i += 1) {
    const blk = dataCw.slice(cursor, cursor + spec.g1DataCw);
    cursor += spec.g1DataCw;
    dataBlocks.push(blk);
    eccBlocks.push(computeRsEcc(blk, spec.eccPerBlock));
  }
  for (let i = 0; i < spec.g2Count; i += 1) {
    const blk = dataCw.slice(cursor, cursor + spec.g2DataCw);
    cursor += spec.g2DataCw;
    dataBlocks.push(blk);
    eccBlocks.push(computeRsEcc(blk, spec.eccPerBlock));
  }

  const out: number[] = [];
  const maxDataLen = Math.max(spec.g1DataCw, spec.g2DataCw);
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const blk of dataBlocks) {
      const v = blk[i];
      if (v !== undefined) out.push(v);
    }
  }
  for (let i = 0; i < spec.eccPerBlock; i += 1) {
    for (const ecc of eccBlocks) {
      const v = ecc[i];
      if (v !== undefined) out.push(v);
    }
  }
  return out;
}

function computeFormatBits(mask: number): number {
  // ECC Level M = 00
  const data = mask & 0x7;
  let rem = data << 10;
  for (let i = 14; i >= 10; i -= 1) {
    if ((rem >>> i) & 1) {
      rem ^= 0x537 << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function computeVersionBits(version: number): number {
  let rem = version << 12;
  for (let i = 17; i >= 12; i -= 1) {
    if ((rem >>> i) & 1) {
      rem ^= 0x1f25 << (i - 12);
    }
  }
  return (version << 12) | rem;
}

function createMatrix(spec: VersionSpec): {
  size: number;
  modules: Uint8Array;
  isFunction: Uint8Array;
} {
  const size = 17 + spec.version * 4;
  const modules = new Uint8Array(size * size);
  const isFunction = new Uint8Array(size * size);

  const setFn = (r: number, c: number, dark: boolean) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    const idx = r * size + c;
    modules[idx] = dark ? 1 : 0;
    isFunction[idx] = 1;
  };

  const drawFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const dark =
          inOuter &&
          (dr === 0 ||
            dr === 6 ||
            dc === 0 ||
            dc === 6 ||
            (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
        setFn(r, c, dark);
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  for (let i = 8; i < size - 8; i += 1) {
    setFn(6, i, i % 2 === 0);
    setFn(i, 6, i % 2 === 0);
  }

  for (const rCenter of spec.align) {
    for (const cCenter of spec.align) {
      if (
        (rCenter <= 8 && cCenter <= 8) ||
        (rCenter <= 8 && cCenter >= size - 9) ||
        (rCenter >= size - 9 && cCenter <= 8)
      ) {
        continue;
      }
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
          setFn(rCenter + dr, cCenter + dc, dark);
        }
      }
    }
  }

  // Reserve format info & dark module
  setFn(size - 8, 8, true);
  for (let i = 0; i <= 8; i += 1) {
    if (i !== 6) {
      setFn(8, i, false);
      setFn(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i += 1) {
    setFn(8, size - 1 - i, false);
    if (i < 7) {
      setFn(size - 1 - i, 8, false);
    }
  }

  if (spec.version >= 7) {
    const vBits = computeVersionBits(spec.version);
    for (let i = 0; i < 18; i += 1) {
      const bit = ((vBits >>> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = (i % 3) + size - 11;
      setFn(a, b, bit);
      setFn(b, a, bit);
    }
  }

  return { size, modules, isFunction };
}

function applyFormatInfo(modules: Uint8Array, size: number, mask: number): void {
  const fmt = computeFormatBits(mask);
  for (let i = 0; i < 15; i += 1) {
    const dark = ((fmt >>> i) & 1) === 1 ? 1 : 0;
    if (i < 6) modules[i * size + 8] = dark;
    else if (i < 8) modules[(i + 1) * size + 8] = dark;
    else modules[(size - 15 + i) * size + 8] = dark;

    if (i < 8) modules[8 * size + (size - 1 - i)] = dark;
    else if (i < 9) modules[8 * size + 7] = dark;
    else modules[8 * size + (14 - i)] = dark;
  }
  modules[(size - 8) * size + 8] = 1;
}

function maskCondition(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
  }
}

function penaltyScore(modules: Uint8Array, size: number): number {
  let score = 0;
  // Rule 1: 5+ consecutive same-color modules
  for (let r = 0; r < size; r += 1) {
    let runColor = -1;
    let runLen = 0;
    let colColor = -1;
    let colLen = 0;
    for (let c = 0; c < size; c += 1) {
      const rv = modules[r * size + c] ?? 0;
      if (rv === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runColor = rv;
        runLen = 1;
      }
      const cv = modules[c * size + r] ?? 0;
      if (cv === colColor) {
        colLen += 1;
      } else {
        if (colLen >= 5) score += 3 + (colLen - 5);
        colColor = cv;
        colLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
    if (colLen >= 5) score += 3 + (colLen - 5);
  }
  // Rule 2: 2x2 blocks
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const v = modules[r * size + c] ?? 0;
      if (
        v === (modules[r * size + c + 1] ?? 0) &&
        v === (modules[(r + 1) * size + c] ?? 0) &&
        v === (modules[(r + 1) * size + c + 1] ?? 0)
      ) {
        score += 3;
      }
    }
  }
  // Rule 4: dark ratio deviation
  let darkCount = 0;
  for (let i = 0; i < modules.length; i += 1) {
    if (modules[i] === 1) darkCount += 1;
  }
  const pct = (darkCount * 100) / (size * size);
  score += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return score;
}

export function encodeQrMatrix(text: string): { size: number; modules: Uint8Array } {
  const bytes = Buffer.from(text, "utf8");
  const spec = pickVersion(bytes.length);
  const dataCw = encodeDataCodewords(bytes, spec);
  const allCw = interleaveCodewords(dataCw, spec);
  const { size, modules, isFunction } = createMatrix(spec);

  // Place data bits in zigzag order
  let bitIndex = 0;
  const totalBits = allCw.length * 8;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let vert = 0; vert < size; vert += 1) {
      const r = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j += 1) {
        const c = right - j;
        const idx = r * size + c;
        if (isFunction[idx] === 1) continue;
        let bit = 0;
        if (bitIndex < totalBits) {
          const cw = allCw[bitIndex >>> 3] ?? 0;
          bit = (cw >>> (7 - (bitIndex & 7))) & 1;
        }
        modules[idx] = bit;
        bitIndex += 1;
      }
    }
  }

  let bestMask = 0;
  let bestScore = Number.MAX_SAFE_INTEGER;
  let bestModules = new Uint8Array(modules.length);

  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = new Uint8Array(modules);
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        const idx = r * size + c;
        if (isFunction[idx] === 0 && maskCondition(mask, r, c)) {
          candidate[idx] = (candidate[idx] ?? 0) ^ 1;
        }
      }
    }
    applyFormatInfo(candidate, size, mask);
    const s = penaltyScore(candidate, size);
    if (s < bestScore) {
      bestScore = s;
      bestMask = mask;
      bestModules = candidate;
    }
  }

  void bestMask;
  return { size, modules: bestModules };
}

export function renderQrSvg(text: string, sizePx = 220): string {
  const safeSize =
    typeof sizePx === "number" && Number.isFinite(sizePx)
      ? Math.max(80, Math.min(1024, Math.trunc(sizePx)))
      : 220;
  const { size, modules } = encodeQrMatrix(text);
  const quiet = 4;
  const total = size + quiet * 2;
  const pathParts: string[] = [];

  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (modules[r * size + c] === 1) {
        pathParts.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${safeSize}" height="${safeSize}" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#ffffff"/><path d="${pathParts.join("")}" fill="#09090b"/></svg>`;
}
