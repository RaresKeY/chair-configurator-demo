// Clean-room zero-dependency glTF 2.0 binary (.glb) parser for Aero 05 variant-aware rendering

const COMP_TYPE_ARRAY = {
  5120: Int8Array,
  5121: Uint8Array,
  5122: Int16Array,
  5123: Uint16Array,
  5125: Uint32Array,
  5126: Float32Array,
};

const TYPE_NUM_COMPS = {
  SCALAR: 1,
  VEC2: 2,
  VEC3: 3,
  VEC4: 4,
  MAT4: 16,
};

export function mat4Identity() {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}

export function mat4Multiply(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4 + 0];
    const b1 = b[c * 4 + 1];
    const b2 = b[c * 4 + 2];
    const b3 = b[c * 4 + 3];
    out[c * 4 + 0] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

function mat4FromTRS(t, r, s) {
  const tx = t ? t[0] : 0;
  const ty = t ? t[1] : 0;
  const tz = t ? t[2] : 0;
  const qx = r ? r[0] : 0;
  const qy = r ? r[1] : 0;
  const qz = r ? r[2] : 0;
  const qw = r ? r[3] : 1;
  const sx = s ? s[0] : 1;
  const sy = s ? s[1] : 1;
  const sz = s ? s[2] : 1;

  const x2 = qx + qx, y2 = qy + qy, z2 = qz + qz;
  const xx = qx * x2, xy = qx * y2, xz = qx * z2;
  const yy = qy * y2, yz = qy * z2, zz = qz * z2;
  const wx = qw * x2, wy = qw * y2, wz = qw * z2;

  const m = new Float32Array(16);
  m[0] = (1 - (yy + zz)) * sx;
  m[1] = (xy + wz) * sx;
  m[2] = (xz - wy) * sx;
  m[3] = 0;

  m[4] = (xy - wz) * sy;
  m[5] = (1 - (xx + zz)) * sy;
  m[6] = (yz + wx) * sy;
  m[7] = 0;

  m[8] = (xz + wy) * sz;
  m[9] = (yz - wx) * sz;
  m[10] = (1 - (xx + yy)) * sz;
  m[11] = 0;

  m[12] = tx;
  m[13] = ty;
  m[14] = tz;
  m[15] = 1;
  return m;
}

function readAccessor(gltf, binBuffer, accIdx, asFloat = false) {
  const acc = gltf.accessors[accIdx];
  const bv = gltf.bufferViews[acc.bufferView];
  const Ctor = COMP_TYPE_ARRAY[acc.componentType];
  if (!Ctor) {
    throw new Error(`Unsupported accessor componentType: ${acc.componentType}`);
  }
  const ncomp = TYPE_NUM_COMPS[acc.type];
  if (!ncomp) {
    throw new Error(`Unsupported accessor type: ${acc.type}`);
  }
  const byteOffset = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const compBytes = Ctor.BYTES_PER_ELEMENT;
  const elemBytes = compBytes * ncomp;
  const stride = bv.byteStride;
  const total = acc.count * ncomp;

  let raw;
  if (stride && stride !== elemBytes) {
    raw = new Ctor(total);
    const dv = new DataView(binBuffer);
    for (let i = 0; i < acc.count; i++) {
      const base = byteOffset + i * stride;
      for (let k = 0; k < ncomp; k++) {
        const off = base + k * compBytes;
        const dst = i * ncomp + k;
        if (acc.componentType === 5126) raw[dst] = dv.getFloat32(off, true);
        else if (acc.componentType === 5125) raw[dst] = dv.getUint32(off, true);
        else if (acc.componentType === 5123) raw[dst] = dv.getUint16(off, true);
        else if (acc.componentType === 5122) raw[dst] = dv.getInt16(off, true);
        else if (acc.componentType === 5121) raw[dst] = dv.getUint8(off);
        else if (acc.componentType === 5120) raw[dst] = dv.getInt8(off);
      }
    }
  } else {
    raw = new Ctor(binBuffer.slice(byteOffset, byteOffset + acc.count * elemBytes));
  }

  if (acc.normalized) {
    const out = new Float32Array(total);
    if (acc.componentType === 5120) {
      for (let i = 0; i < total; i++) out[i] = Math.max(raw[i] / 127.0, -1.0);
    } else if (acc.componentType === 5121) {
      for (let i = 0; i < total; i++) out[i] = raw[i] / 255.0;
    } else if (acc.componentType === 5122) {
      for (let i = 0; i < total; i++) out[i] = Math.max(raw[i] / 32767.0, -1.0);
    } else if (acc.componentType === 5123) {
      for (let i = 0; i < total; i++) out[i] = raw[i] / 65535.0;
    } else {
      out.set(raw);
    }
    return out;
  }

  if (asFloat && !(raw instanceof Float32Array)) {
    const out = new Float32Array(total);
    out.set(raw);
    return out;
  }

  if (!asFloat && raw instanceof Uint8Array) {
    const out = new Uint16Array(total);
    out.set(raw);
    return out;
  }

  return raw;
}

// Per-triangle MikkTSpace-style tangent accumulation in metric world space (via worldMatrix)
// so non-uniform KHR_mesh_quantization node scales never skew Gram-Schmidt orthogonalization
// or handedness (w = ±1). Stored back in local space for mat3(uModel) * aTangent.xyz.
function computeTangents(position, normal, uv, indices, worldMatrix) {
  const nVerts = position.length / 3;
  const tan1 = new Float32Array(nVerts * 3);
  const tan2 = new Float32Array(nVerts * 3);

  if (uv && indices) {
    for (let i = 0; i < indices.length; i += 3) {
      const i0 = indices[i];
      const i1 = indices[i + 1];
      const i2 = indices[i + 2];

      const p0 = i0 * 3, p1 = i1 * 3, p2 = i2 * 3;
      const e1x = position[p1] - position[p0];
      const e1y = position[p1 + 1] - position[p0 + 1];
      const e1z = position[p1 + 2] - position[p0 + 2];
      const e2x = position[p2] - position[p0];
      const e2y = position[p2 + 1] - position[p0 + 1];
      const e2z = position[p2 + 2] - position[p0 + 2];

      const u0 = i0 * 2, u1 = i1 * 2, u2 = i2 * 2;
      const s1 = uv[u1] - uv[u0];
      const t1 = uv[u1 + 1] - uv[u0 + 1];
      const s2 = uv[u2] - uv[u0];
      const t2 = uv[u2 + 1] - uv[u0 + 1];

      const denom = s1 * t2 - s2 * t1;
      if (Math.abs(denom) <= 1e-12) continue;
      const r = 1.0 / denom;

      const sdx = (t2 * e1x - t1 * e2x) * r;
      const sdy = (t2 * e1y - t1 * e2y) * r;
      const sdz = (t2 * e1z - t1 * e2z) * r;

      const tdx = (s1 * e2x - s2 * e1x) * r;
      const tdy = (s1 * e2y - s2 * e1y) * r;
      const tdz = (s1 * e2z - s2 * e1z) * r;

      tan1[p0] += sdx; tan1[p0 + 1] += sdy; tan1[p0 + 2] += sdz;
      tan1[p1] += sdx; tan1[p1 + 1] += sdy; tan1[p1 + 2] += sdz;
      tan1[p2] += sdx; tan1[p2 + 1] += sdy; tan1[p2 + 2] += sdz;

      tan2[p0] += tdx; tan2[p0 + 1] += tdy; tan2[p0 + 2] += tdz;
      tan2[p1] += tdx; tan2[p1 + 1] += tdy; tan2[p1 + 2] += tdz;
      tan2[p2] += tdx; tan2[p2 + 1] += tdy; tan2[p2 + 2] += tdz;
    }
  }

  // Column-major upper 3x3 of worldMatrix, its inverse M^-1, and normal matrix (M^-1)^T
  const m = worldMatrix || [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const a00 = m[0], a01 = m[1], a02 = m[2];
  const a10 = m[4], a11 = m[5], a12 = m[6];
  const a20 = m[8], a21 = m[9], a22 = m[10];
  const c00 = a11 * a22 - a21 * a12;
  const c10 = a20 * a12 - a10 * a22;
  const c20 = a10 * a21 - a20 * a11;
  const c01 = a21 * a02 - a01 * a22;
  const c11 = a00 * a22 - a20 * a02;
  const c21 = a20 * a01 - a00 * a21;
  const c02 = a01 * a12 - a11 * a02;
  const c12 = a10 * a02 - a00 * a12;
  const c22 = a00 * a11 - a10 * a01;
  const det = a00 * c00 + a10 * c01 + a20 * c02;
  const hasInv = Math.abs(det) > 1e-24;
  const invDet = hasInv ? 1.0 / det : 0.0;

  const out = new Float32Array(nVerts * 4);
  for (let i = 0; i < nVerts; i++) {
    const p = i * 3;
    const lnx = normal ? normal[p] : 0;
    const lny = normal ? normal[p + 1] : 1;
    const lnz = normal ? normal[p + 2] : 0;

    // World-space normal = (M^-1)^T * N_local (note: invDet sign preserves orientation)
    let nx, ny, nz;
    if (hasInv) {
      nx = (c00 * lnx + c01 * lny + c02 * lnz) * invDet;
      ny = (c10 * lnx + c11 * lny + c12 * lnz) * invDet;
      nz = (c20 * lnx + c21 * lny + c22 * lnz) * invDet;
    } else {
      nx = lnx; ny = lny; nz = lnz;
    }
    const nLen = Math.hypot(nx, ny, nz);
    if (nLen > 1e-8) {
      nx /= nLen; ny /= nLen; nz /= nLen;
    } else {
      nx = 0; ny = 1; nz = 0;
    }

    const lt1x = tan1[p], lt1y = tan1[p + 1], lt1z = tan1[p + 2];
    const t1x = a00 * lt1x + a10 * lt1y + a20 * lt1z;
    const t1y = a01 * lt1x + a11 * lt1y + a21 * lt1z;
    const t1z = a02 * lt1x + a12 * lt1y + a22 * lt1z;

    const ndt = nx * t1x + ny * t1y + nz * t1z;
    let tx = t1x - nx * ndt;
    let ty = t1y - ny * ndt;
    let tz = t1z - nz * ndt;
    let tLen = Math.hypot(tx, ty, tz);

    if (tLen < 1e-6) {
      // Deterministic orthonormal fallback tangent for missing/degenerate UV islands
      if (Math.abs(ny) < 0.9) {
        tx = nz; ty = 0; tz = -nx;
      } else {
        tx = 0; ty = -nz; tz = ny;
      }
      tLen = Math.hypot(tx, ty, tz) || 1;
    }
    tx /= tLen; ty /= tLen; tz /= tLen;

    const lt2x = tan2[p], lt2y = tan2[p + 1], lt2z = tan2[p + 2];
    const t2x = a00 * lt2x + a10 * lt2y + a20 * lt2z;
    const t2y = a01 * lt2x + a11 * lt2y + a21 * lt2z;
    const t2z = a02 * lt2x + a12 * lt2y + a22 * lt2z;

    const cx = ny * tz - nz * ty;
    const cy = nz * tx - nx * tz;
    const cz = nx * ty - ny * tx;
    const w = (cx * t2x + cy * t2y + cz * t2z) < 0.0 ? -1.0 : 1.0;

    // Map world-space orthogonalized tangent back to local space: T_local = M^-1 * T_world
    let ox, oy, oz;
    if (hasInv) {
      ox = (c00 * tx + c10 * ty + c20 * tz) * invDet;
      oy = (c01 * tx + c11 * ty + c21 * tz) * invDet;
      oz = (c02 * tx + c12 * ty + c22 * tz) * invDet;
      const oLen = Math.hypot(ox, oy, oz);
      if (oLen > 1e-12) {
        ox /= oLen; oy /= oLen; oz /= oLen;
      } else {
        ox = tx; oy = ty; oz = tz;
      }
    } else {
      ox = tx; oy = ty; oz = tz;
    }

    const o = i * 4;
    out[o] = ox;
    out[o + 1] = oy;
    out[o + 2] = oz;
    out[o + 3] = w;
  }
  return out;
}

export function isVariantActive(variantGroup, variantValue, cfg) {
  if (!variantGroup) return true;
  if (variantGroup === "headrest") return Boolean(cfg.headrest);
  if (variantGroup === "baseStyle") return cfg.baseStyle === variantValue;
  if (variantGroup === "casterStyle") return cfg.casterStyle === variantValue;
  return true;
}

export async function parseGLB(arrayBuffer) {
  const dv = new DataView(arrayBuffer);
  const magic = dv.getUint32(0, true);
  const version = dv.getUint32(4, true);
  if (magic !== 0x46546c67 || version !== 2) {
    throw new Error("Invalid GLB 2.0 header");
  }
  const c0Len = dv.getUint32(12, true);
  const jsonText = new TextDecoder("utf-8").decode(new Uint8Array(arrayBuffer, 20, c0Len));
  const gltf = JSON.parse(jsonText);
  const c1Off = 20 + c0Len;
  const c1Len = dv.getUint32(c1Off, true);
  const binBuffer = arrayBuffer.slice(c1Off + 8, c1Off + 8 + c1Len);

  const worldMats = new Array((gltf.nodes || []).length);
  function walk(ni, parentM) {
    const n = gltf.nodes[ni];
    const localM = n.matrix
      ? new Float32Array(n.matrix)
      : mat4FromTRS(n.translation, n.rotation, n.scale);
    const worldM = mat4Multiply(parentM, localM);
    worldMats[ni] = worldM;
    for (const ch of n.children || []) walk(ch, worldM);
  }
  const scene = gltf.scenes[gltf.scene || 0];
  for (const root of scene.nodes) walk(root, mat4Identity());

  const drawItems = [];
  const minB = [Infinity, Infinity, Infinity];
  const maxB = [-Infinity, -Infinity, -Infinity];
  let totalTris = 0;

  for (let ni = 0; ni < gltf.nodes.length; ni++) {
    const node = gltf.nodes[ni];
    if (node.mesh === undefined) continue;
    const mesh = gltf.meshes[node.mesh];
    const worldMatrix = worldMats[ni];
    const partName = mesh.extras?.part || node.name || mesh.name || "";
    const variantGroup = node.extras?.variantGroup || mesh.extras?.variantGroup || null;
    const variantValue = node.extras?.variantValue || mesh.extras?.variantValue || null;

    for (let pi = 0; pi < mesh.primitives.length; pi++) {
      const pr = mesh.primitives[pi];
      const attrs = pr.attributes;
      const position = readAccessor(gltf, binBuffer, attrs.POSITION, true);
      const normal = attrs.NORMAL !== undefined ? readAccessor(gltf, binBuffer, attrs.NORMAL, true) : null;
      const uv = attrs.TEXCOORD_0 !== undefined ? readAccessor(gltf, binBuffer, attrs.TEXCOORD_0, true) : null;
      const uv1 = attrs.TEXCOORD_1 !== undefined ? readAccessor(gltf, binBuffer, attrs.TEXCOORD_1, true) : null;
      const indices = pr.indices !== undefined
        ? readAccessor(gltf, binBuffer, pr.indices, false)
        : new Uint32Array(position.length / 3).map((_, idx) => idx);
      const tangent = attrs.TANGENT !== undefined
        ? readAccessor(gltf, binBuffer, attrs.TANGENT, true)
        : computeTangents(position, normal, uv, indices, worldMatrix);

      for (let k = 0; k < position.length; k += 3) {
        const x = position[k], y = position[k + 1], z = position[k + 2];
        const wx = worldMatrix[0] * x + worldMatrix[4] * y + worldMatrix[8] * z + worldMatrix[12];
        const wy = worldMatrix[1] * x + worldMatrix[5] * y + worldMatrix[9] * z + worldMatrix[13];
        const wz = worldMatrix[2] * x + worldMatrix[6] * y + worldMatrix[10] * z + worldMatrix[14];
        if (wx < minB[0]) minB[0] = wx;
        if (wy < minB[1]) minB[1] = wy;
        if (wz < minB[2]) minB[2] = wz;
        if (wx > maxB[0]) maxB[0] = wx;
        if (wy > maxB[1]) maxB[1] = wy;
        if (wz > maxB[2]) maxB[2] = wz;
      }

      const mat = pr.material !== undefined ? gltf.materials[pr.material] : null;
      const zone = mat?.extras?.zone || "mechanism";
      const tris = indices.length / 3;
      totalTris += tris;

      drawItems.push({
        nodeName: node.name || mesh.name,
        meshName: mesh.name,
        partName,
        zone,
        variantGroup,
        variantValue,
        tris,
        materialIndex: pr.material ?? -1,
        material: mat,
        worldMatrix,
        position,
        normal,
        uv,
        uv1,
        tangent,
        indices,
      });
    }
  }

  return {
    drawItems,
    totalTris,
    bounds: {
      min: minB,
      max: maxB,
      center: [(minB[0] + maxB[0]) * 0.5, (minB[1] + maxB[1]) * 0.5, (minB[2] + maxB[2]) * 0.5],
      size: [maxB[0] - minB[0], maxB[1] - minB[1], maxB[2] - minB[2]],
    },
  };
}
