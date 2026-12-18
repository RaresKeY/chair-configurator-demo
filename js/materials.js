// Clean-room calibrated corporate finishes & procedural micro-detail textures for Aero 05

export const SEAT_COLOURS = [
  { hex: "#343638", pl: "Antracyt", en: "Anthracite", linearTint: [0.204, 0.212, 0.220] },
  { hex: "#8d573f", pl: "Terakota", en: "Terracotta", linearTint: [0.553, 0.341, 0.247] },
  { hex: "#d4c7af", pl: "Len", en: "Linen", linearTint: [0.831, 0.780, 0.686] },
  { hex: "#b18c5a", pl: "Karmel", en: "Caramel", linearTint: [0.694, 0.549, 0.353] },
  { hex: "#707c61", pl: "Oliwka", en: "Olive", linearTint: [0.439, 0.486, 0.380] },
  { hex: "#335761", pl: "Petrol", en: "Petrol", linearTint: [0.200, 0.341, 0.380] },
];

export const MESH_COLOURS = [
  { hex: "#343a39", pl: "Grafit", en: "Graphite", color: [0.176, 0.196, 0.212], sheenColor: [0.46, 0.50, 0.56], openness: 0.48 },
  { hex: "#c8ccd1", pl: "Srebrna Mgła", en: "Mineral Mist", color: [0.745, 0.768, 0.796], sheenColor: [0.94, 0.96, 0.98], openness: 0.46 },
  { hex: "#1b1e22", pl: "Obsydian", en: "Obsidian", color: [0.090, 0.098, 0.114], sheenColor: [0.34, 0.37, 0.42], openness: 0.48 },
  { hex: "#455d70", pl: "Łupek", en: "Slate Blue", color: [0.245, 0.325, 0.400], sheenColor: [0.54, 0.66, 0.76], openness: 0.48 },
  { hex: "#8e8275", pl: "Taupe", en: "Warm Taupe", color: [0.502, 0.459, 0.412], sheenColor: [0.75, 0.71, 0.66], openness: 0.46 },
  { hex: "#2f473c", pl: "Głęboka Sosna", en: "Deep Pine", color: [0.180, 0.275, 0.231], sheenColor: [0.46, 0.58, 0.52], openness: 0.48 },
];

export const FRAME_COLOURS = [
  { hex: "#24282a", pl: "Czerń", en: "Obsidian", color: [0.135, 0.145, 0.158], roughness: 0.46, metallic: 0.04, clearcoat: 0.08, clearcoatRoughness: 0.44, pattern: "polymer", tileScale: 12.0, normalStrength: 0.15, albedoVar: 0.02, roughVar: 0.03 },
  { hex: "#eceae5", pl: "Porcelana", en: "Porcelain", color: [0.878, 0.871, 0.847], roughness: 0.44, metallic: 0.0, clearcoat: 0.10, clearcoatRoughness: 0.40, pattern: "polymer", tileScale: 12.0, normalStrength: 0.14, albedoVar: 0.015, roughVar: 0.025 },
  { hex: "#545a60", pl: "Grafit", en: "Anodized Graphite", color: [0.295, 0.314, 0.341], roughness: 0.32, metallic: 0.78, clearcoat: 0.0, clearcoatRoughness: 0.35, pattern: "brushed", tileScale: 10.0, normalStrength: 0.14, albedoVar: 0.025, roughVar: 0.04 },
  { hex: "#9aa2aa", pl: "Tytan", en: "Brushed Titanium", color: [0.608, 0.635, 0.667], roughness: 0.28, metallic: 0.86, clearcoat: 0.0, clearcoatRoughness: 0.30, pattern: "brushed", tileScale: 10.0, normalStrength: 0.14, albedoVar: 0.02, roughVar: 0.04 },
];

export const BASE_FINISHES = [
  { hex: "#c8cdd3", pl: "Aluminium", en: "Brushed Aluminum", color: [0.776, 0.796, 0.820], roughness: 0.24, metallic: 0.93, clearcoat: 0.0, clearcoatRoughness: 0.3, pattern: "brushed", tileScale: 8.0, normalStrength: 0.13, albedoVar: 0.02, roughVar: 0.04 },
  { hex: "#e5e9ee", pl: "Chrom", en: "Polished Chrome", color: [0.894, 0.910, 0.933], roughness: 0.10, metallic: 0.98, clearcoat: 0.0, clearcoatRoughness: 0.1, pattern: "polymer", tileScale: 6.0, normalStrength: 0.03, albedoVar: 0.005, roughVar: 0.01 },
  { hex: "#24282a", pl: "Czerń mat", en: "Matte Obsidian", color: [0.133, 0.145, 0.165], roughness: 0.42, metallic: 0.22, clearcoat: 0.06, clearcoatRoughness: 0.42, pattern: "polymer", tileScale: 12.0, normalStrength: 0.15, albedoVar: 0.02, roughVar: 0.03 },
  { hex: "#a78e70", pl: "Brąz satyna", en: "Warm Satin Bronze", color: [0.655, 0.557, 0.439], roughness: 0.27, metallic: 0.88, clearcoat: 0.0, clearcoatRoughness: 0.25, pattern: "brushed", tileScale: 8.0, normalStrength: 0.14, albedoVar: 0.02, roughVar: 0.04 },
];

export function buildRendererConfig(state) {
  const seatHex = SEAT_COLOURS.find((c) => c.hex === state.seat) || SEAT_COLOURS[0];
  const meshHex = MESH_COLOURS.find((c) => c.hex === state.back) || MESH_COLOURS[0];
  const frameObj = FRAME_COLOURS.find((c) => c.hex === state.frame) || FRAME_COLOURS[0];
  const baseObj = BASE_FINISHES.find((c) => c.hex === state.baseFinish) || BASE_FINISHES[0];

  const fabricMode = state.fabric || "weave";
  const seatMaterial = fabricMode === "leather"
    ? {
        color: seatHex.linearTint,
        roughness: 0.44,
        metallic: 0.0,
        sheen: 0.08,
        sheenColor: seatHex.linearTint.map((v) => Math.min(1, v * 1.28)),
        clearcoat: 0.22,
        pattern: "leather",
        tileScale: 16.0,
        normalStrength: 0.16,
        albedoVar: 0.032,
        roughVar: 0.04,
      }
    : fabricMode === "plain"
    ? {
        color: seatHex.linearTint,
        roughness: 0.86,
        metallic: 0.0,
        sheen: 0.52,
        sheenColor: seatHex.linearTint.map((v) => Math.min(1, v * 1.22 + 0.08)),
        clearcoat: 0.0,
        pattern: "wool",
        tileScale: 16.0,
        normalStrength: 0.36,
        albedoVar: 0.055,
        roughVar: 0.05,
      }
    : {
        color: seatHex.linearTint,
        roughness: 0.82,
        metallic: 0.0,
        sheen: 0.45,
        sheenColor: seatHex.linearTint.map((v) => Math.min(1, v * 1.22 + 0.06)),
        clearcoat: 0.0,
        pattern: "weave",
        tileScale: 18.0,
        normalStrength: 0.46,
        albedoVar: 0.075,
        roughVar: 0.06,
      };

  return {
    seat: seatMaterial,
    mesh: {
      color: meshHex.color,
      roughness: 0.62,
      metallic: 0.0,
      sheen: 0.44,
      sheenColor: meshHex.sheenColor,
      openness: meshHex.openness,
    },
    frame: frameObj,
    spine: frameObj,
    base: baseObj,
    syncYokes: state.baseFinish === "#24282a" || state.baseFinish === "#a78e70",
    headrest: state.headrest === "on",
    baseStyle: state.baseStyle || "arch",
    casterStyle: state.casterStyle || "hollow",
  };
}

// Fast deterministic tileable procedural micro-detail textures (RGBA: RGB = tangent normal, A = height)
function hash2(x, y, seed) {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function periodicNoise(u, v, freq, seed) {
  const fx = u * freq;
  const fy = v * freq;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const ix0 = ((x0 % freq) + freq) % freq;
  const iy0 = ((y0 % freq) + freq) % freq;
  const ix1 = (ix0 + 1) % freq;
  const iy1 = (iy0 + 1) % freq;
  const a = hash2(ix0, iy0, seed);
  const b = hash2(ix1, iy0, seed);
  const c = hash2(ix0, iy1, seed);
  const d = hash2(ix1, iy1, seed);
  return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
}

function generateHeightField(pattern, size = 128) {
  const h = new Float32Array(size * size);
  const PI2 = Math.PI * 2;
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      let val = 0.5;
      if (pattern === "leather") {
        const n1 = periodicNoise(u, v, 24, 11);
        const n2 = periodicNoise(u, v, 48, 29);
        const n3 = periodicNoise(u, v, 10, 47);
        const cell = Math.abs(Math.sin((u * 20 + n1 * 0.85) * Math.PI) * Math.sin((v * 20 + n2 * 0.85) * Math.PI));
        val = 0.25 + 0.45 * Math.pow(cell, 0.55) + 0.18 * n2 + 0.12 * n3;
      } else if (pattern === "wool") {
        const freq = 32;
        const warp = Math.sin(u * freq * PI2);
        const weft = Math.sin(v * freq * PI2);
        const diag = Math.sin((u + v) * freq * 0.5 * PI2);
        const yarn = diag >= 0 ? 0.5 + 0.34 * warp : 0.5 + 0.34 * weft;
        const fuzz = (periodicNoise(u, v, 64, 73) - 0.5) * 0.22;
        val = yarn + fuzz;
      } else if (pattern === "weave") {
        const freq = 36;
        const cx = Math.floor(u * freq) & 1;
        const cy = Math.floor(v * freq) & 1;
        const fx = (u * freq) % 1;
        const fy = (v * freq) % 1;
        const strand = (cx ^ cy) ? Math.sin(fx * Math.PI) : Math.sin(fy * Math.PI);
        const micro = (periodicNoise(u, v, 64, 91) - 0.5) * 0.14;
        val = 0.25 + 0.62 * strand + micro;
      } else if (pattern === "brushed") {
        const streak = periodicNoise(u, v, 8, 307) * 0.3 + periodicNoise(u * 0.25, v, 64, 331) * 0.7;
        val = 0.35 + 0.45 * streak;
      } else {
        val = 0.35 + 0.30 * periodicNoise(u, v, 48, 401) + 0.15 * periodicNoise(u, v, 96, 419);
      }
      h[y * size + x] = Math.max(0, Math.min(1, val));
    }
  }
  return h;
}

const detailCache = new Map();

export function getDetailTextureData(pattern, size = 128) {
  const key = `${pattern}_${size}`;
  if (detailCache.has(key)) return detailCache.get(key);
  const h = generateHeightField(pattern, size);
  const rgba = new Uint8Array(size * size * 4);
  const slopeScale = pattern === "brushed" ? 1.4 : pattern === "polymer" ? 1.2 : 2.6;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (h[y * size + xp] - h[y * size + xm]) * slopeScale;
      const dy = (h[yp * size + x] - h[ym * size + x]) * slopeScale;
      let nx = -dx;
      let ny = -dy;
      let nz = 1.0;
      const inv = 1.0 / Math.hypot(nx, ny, nz);
      nx *= inv;
      ny *= inv;
      nz *= inv;
      const i = (y * size + x) * 4;
      rgba[i] = Math.round((nx * 0.5 + 0.5) * 255);
      rgba[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      rgba[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      rgba[i + 3] = Math.round(h[y * size + x] * 255);
    }
  }
  const result = { size, rgba };
  detailCache.set(key, result);
  return result;
}
