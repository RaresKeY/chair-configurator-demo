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

function readAccessor(gltf, binBuffer, accIdx) {
  const acc = gltf.accessors[accIdx];
  const bv = gltf.bufferViews[acc.bufferView];
  const Ctor = COMP_TYPE_ARRAY[acc.componentType];
  const ncomp = TYPE_NUM_COMPS[acc.type];
  const byteOffset = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const elemBytes = Ctor.BYTES_PER_ELEMENT * ncomp;
  const stride = bv.byteStride;
  if (stride && stride !== elemBytes) {
    const out = new Ctor(acc.count * ncomp);
    const dv = new DataView(binBuffer);
    for (let i = 0; i < acc.count; i++) {
      const base = byteOffset + i * stride;
      for (let k = 0; k < ncomp; k++) {
        const off = base + k * Ctor.BYTES_PER_ELEMENT;
        if (acc.componentType === 5126) out[i * ncomp + k] = dv.getFloat32(off, true);
        else if (acc.componentType === 5123) out[i * ncomp + k] = dv.getUint16(off, true);
        else if (acc.componentType === 5125) out[i * ncomp + k] = dv.getUint32(off, true);
        else if (acc.componentType === 5121) out[i * ncomp + k] = dv.getUint8(off);
      }
    }
    return out;
  }
  return new Ctor(binBuffer.slice(byteOffset, byteOffset + acc.count * elemBytes));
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
      const position = readAccessor(gltf, binBuffer, attrs.POSITION);
      const normal = attrs.NORMAL !== undefined ? readAccessor(gltf, binBuffer, attrs.NORMAL) : null;
      const uv = attrs.TEXCOORD_0 !== undefined ? readAccessor(gltf, binBuffer, attrs.TEXCOORD_0) : null;
      const uv1 = attrs.TEXCOORD_1 !== undefined ? readAccessor(gltf, binBuffer, attrs.TEXCOORD_1) : null;
      const tangent = attrs.TANGENT !== undefined ? readAccessor(gltf, binBuffer, attrs.TANGENT) : null;
      const indices = pr.indices !== undefined
        ? readAccessor(gltf, binBuffer, pr.indices)
        : new Uint32Array(position.length / 3).map((_, idx) => idx);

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
