// Clean-room zero-dependency WebGL2 Studio PBR + Prefiltered IBL + 2K PCF Shadow + Translucent Mesh Renderer

import { isVariantActive } from "./glb.js?v=6";
import { getDetailTextureData } from "./materials.js?v=6";

function perspective(fovRad, aspect, near, far) {
  const f = 1 / Math.tan(fovRad * 0.5);
  const nf = 1 / (near - far);
  const m = new Float32Array(16);
  m[0] = f / aspect;
  m[5] = f;
  m[10] = (far + near) * nf;
  m[11] = -1;
  m[14] = 2 * far * near * nf;
  return m;
}

function ortho(l, r, b, t, n, f) {
  const m = new Float32Array(16);
  m[0] = 2 / (r - l);
  m[5] = 2 / (t - b);
  m[10] = -2 / (f - n);
  m[12] = -(r + l) / (r - l);
  m[13] = -(t + b) / (t - b);
  m[14] = -(f + n) / (f - n);
  m[15] = 1;
  return m;
}

function lookAt(eye, target, up) {
  let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
  let zl = Math.hypot(zx, zy, zz) || 1;
  zx /= zl; zy /= zl; zz /= zl;
  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  let xl = Math.hypot(xx, xy, xz) || 1;
  xx /= xl; xy /= xl; xz /= xl;
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;
  const m = new Float32Array(16);
  m[0] = xx; m[4] = xy; m[8] = xz; m[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
  m[1] = yx; m[5] = yy; m[9] = yz; m[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
  m[2] = zx; m[6] = zy; m[10] = zz; m[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
  m[3] = 0; m[7] = 0; m[11] = 0; m[15] = 1;
  return m;
}

function mul4(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
    out[c * 4 + 0] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

function normalMat3(m) {
  // Column-major upper 3x3: col0=(a00,a01,a02), col1=(a10,a11,a12), col2=(a20,a21,a22)
  const a00 = m[0], a01 = m[1], a02 = m[2];
  const a10 = m[4], a11 = m[5], a12 = m[6];
  const a20 = m[8], a21 = m[9], a22 = m[10];
  // Cofactors of A; column-major (A^-1)^T = cof(A) / det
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
  const inv = det !== 0 ? 1 / det : 1;
  return new Float32Array([
    c00 * inv, c10 * inv, c20 * inv,
    c01 * inv, c11 * inv, c21 * inv,
    c02 * inv, c12 * inv, c22 * inv,
  ]);
}

function srgbToLin(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

const SHADOW_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPosition;
uniform mat4 uLightVP;
uniform mat4 uModel;
void main() {
  gl_Position = uLightVP * uModel * vec4(aPosition, 1.0);
}`;

const SHADOW_FS = `#version 300 es
precision highp float;
void main() {}`;

const CHAIR_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUV;
layout(location = 3) in vec4 aTangent;
layout(location = 4) in vec2 aUV1;

uniform mat4 uViewProj;
uniform mat4 uLightVP;
uniform mat4 uModel;
uniform mat3 uNormalMat;

out vec3 vWorldPos;
out vec3 vNormal;
out vec4 vTangent;
out vec2 vUV;
out vec2 vUV1;
out vec4 vShadowCoord;

void main() {
  vec4 wp = uModel * vec4(aPosition, 1.0);
  vWorldPos = wp.xyz;
  vNormal = normalize(uNormalMat * aNormal);
  // Tangents transform by mat3(uModel) (not inverse-transpose) under non-uniform node scale.
  vTangent = vec4(normalize(mat3(uModel) * aTangent.xyz), aTangent.w);
  vUV = aUV;
  vUV1 = aUV1;
  vShadowCoord = uLightVP * wp;
  gl_Position = uViewProj * wp;
}`;

const CHAIR_FS = `#version 300 es
precision highp float;
precision highp sampler2DShadow;

in vec3 vWorldPos;
in vec3 vNormal;
in vec4 vTangent;
in vec2 vUV;
in vec2 vUV1;
in vec4 vShadowCoord;

uniform vec3 uCamPos;
// 0=seat, 1=frame, 2=base, 3=mechanism, 4=caster_yoke, 5=caster_wheel, 6=mesh, 7=spine, 8=chrome, 9=arm_pad
uniform int uZoneId;

uniform vec3 uSeatColor;
uniform vec4 uSeatPbr;
uniform vec3 uSeatSheenCol;
uniform vec4 uSeatDetail;

uniform vec3 uFrameColor;
uniform vec4 uFramePbr;
uniform vec4 uFrameDetail;

uniform vec3 uSpineColor;
uniform vec4 uSpinePbr;
uniform vec4 uSpineDetail;

uniform vec3 uBaseColor;
uniform vec4 uBasePbr;
uniform vec4 uBaseDetail;

uniform vec3 uYokeColor;
uniform vec2 uYokePbr;

uniform vec3 uMeshColor;
uniform vec4 uMeshPbr;
uniform vec3 uMeshSheenCol;

uniform sampler2D uAO;
uniform sampler2D uDetailSeat;
uniform sampler2D uDetailZone;
uniform samplerCube uEnvMap;
uniform sampler2DShadow uShadowMap;

out vec4 fragColor;

const float PI = 3.14159265359;

vec3 decodeRGBM(vec4 rgbm) {
  return rgbm.rgb * (rgbm.a * 6.0);
}

vec3 sampleEnv(vec3 dir, float rough) {
  float lod = clamp(rough, 0.0, 1.0) * 4.0;
  return decodeRGBM(textureLod(uEnvMap, dir, lod));
}

float sampleShadow(vec4 sc, vec3 N, vec3 L) {
  vec3 p = sc.xyz / sc.w * 0.5 + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
  float ndl = max(dot(N, L), 0.0);
  float bias = max(0.00075, 0.0024 * (1.0 - ndl));
  vec2 texel = vec2(1.0 / 2048.0);
  const vec2 taps[16] = vec2[16](
    vec2(-0.94201624, -0.39906216), vec2(0.94558609, -0.76890725),
    vec2(-0.09418410, -0.92938870), vec2(0.34495938, 0.29387760),
    vec2(-0.91588581, 0.45771432), vec2(-0.81544232, -0.87912464),
    vec2(-0.38277543, 0.27676845), vec2(0.97484398, 0.75648379),
    vec2(0.44323325, -0.97511554), vec2(0.53742981, -0.47373420),
    vec2(-0.26496911, -0.41893023), vec2(0.79197514, 0.19090188),
    vec2(-0.24188840, 0.99706507), vec2(-0.81409955, 0.91437590),
    vec2(0.19984126, 0.78641367), vec2(0.14383161, -0.14100790)
  );
  float sum = 0.0;
  for (int i = 0; i < 16; i++) {
    sum += texture(uShadowMap, vec3(p.xy + taps[i] * texel * 2.1, p.z - bias));
  }
  return sum / 16.0;
}

float D_GGX(float NoH, float a) {
  float a2 = a * a;
  float d = (NoH * NoH) * (a2 - 1.0) + 1.0;
  return a2 / (PI * d * d + 1e-6);
}

float G_Smith(float NoV, float NoL, float r) {
  float k = (r + 1.0);
  k = (k * k) * 0.125;
  float gv = NoV / (NoV * (1.0 - k) + k + 1e-5);
  float gl = NoL / (NoL * (1.0 - k) + k + 1e-5);
  return gv * gl;
}

vec3 F_Schlick(float cosTheta, vec3 F0) {
  return F0 + (1.0 - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

vec3 F_SchlickRoughness(float cosTheta, vec3 F0, float r) {
  return F0 + (max(vec3(1.0 - r), F0) - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

vec2 envBRDFApprox(float rough, float NoV) {
  const vec4 c0 = vec4(-1.0, -0.0275, -0.572, 0.022);
  const vec4 c1 = vec4(1.0, 0.0425, 1.04, -0.04);
  vec4 r = rough * c0 + c1;
  float a004 = min(r.x * r.x, exp2(-9.28 * NoV)) * r.x + r.y;
  return vec2(-1.04, 1.04) * a004 + r.zw;
}

vec3 evalDirectLight(vec3 N, vec3 V, vec3 L, vec3 lightCol, vec3 albedo, float rough, float metal, float sheen, vec3 sheenCol, float cc, float ccRough) {
  float NoL = max(dot(N, L), 0.0);
  if (NoL <= 0.0) return vec3(0.0);
  float NoV = max(dot(N, V), 0.001);
  vec3 H = normalize(V + L);
  float NoH = max(dot(N, H), 0.0);
  float VoH = max(dot(V, H), 0.0);

  vec3 F0 = mix(vec3(0.04), albedo, metal);
  float a = max(rough * rough, 0.004);
  float D = D_GGX(NoH, a);
  float G = G_Smith(NoV, NoL, rough);
  vec3 F = F_Schlick(VoH, F0);

  vec3 spec = (D * G * F) / (4.0 * NoV * NoL + 1e-4);
  vec3 kD = (1.0 - F) * (1.0 - metal);
  vec3 diff = kD * albedo / PI;

  vec3 sheenTerm = vec3(0.0);
  if (sheen > 0.001) {
    float sin2 = max(1.0 - NoH * NoH, 0.0);
    float invR = 1.0 / 0.55;
    float dSheen = (2.0 + invR) * pow(sin2, invR * 0.5) / (2.0 * PI);
    float fres = pow(1.0 - NoV, 2.5);
    sheenTerm = sheen * sheenCol * (0.14 * dSheen + 0.12 * fres);
  }

  vec3 ccTerm = vec3(0.0);
  if (cc > 0.001) {
    float acc = max(ccRough * ccRough, 0.008);
    float Dcc = D_GGX(NoH, acc);
    float Gcc = G_Smith(NoV, NoL, ccRough);
    float Fcc = 0.04 + 0.96 * pow(1.0 - VoH, 5.0);
    ccTerm = vec3(cc * (Dcc * Gcc * Fcc) / (4.0 * NoV * NoL + 1e-4));
  }

  return (diff + spec + sheenTerm + ccTerm) * lightCol * NoL;
}

vec3 acesToneMap(vec3 x) {
  const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec3 Ngeom = normalize(vNormal);
  if (uZoneId == 6 && !gl_FrontFacing) {
    Ngeom = -Ngeom;
  }
  vec3 T = normalize(vTangent.xyz - Ngeom * dot(Ngeom, vTangent.xyz));
  vec3 B = cross(Ngeom, T) * (vTangent.w < 0.0 ? -1.0 : 1.0);
  mat3 TBN = mat3(T, B, Ngeom);

  float aoRaw = texture(uAO, vUV1).r;
  float ao = mix(0.42, 1.0, aoRaw);

  vec3 albedo = vec3(0.18);
  float rough = 0.5;
  float metal = 0.0;
  float sheen = 0.0;
  vec3 sheenCol = vec3(0.0);
  float cc = 0.0;
  float ccRough = 0.4;
  float alpha = 1.0;
  vec3 detNts = vec3(0.0, 0.0, 1.0);
  float detStr = 0.0;

  if (uZoneId == 0) {
    vec4 dU = texture(uDetailSeat, vUV * uSeatDetail.x);
    float hU = dU.a - 0.5;
    albedo = uSeatColor * (1.0 + hU * uSeatDetail.z * 2.2);
    rough = clamp(uSeatPbr.x - hU * uSeatDetail.w * 1.4, 0.08, 0.98);
    metal = uSeatPbr.y;
    sheen = uSeatPbr.z;
    sheenCol = uSeatSheenCol;
    cc = uSeatPbr.w;
    ccRough = 0.34;
    detNts = dU.xyz * 2.0 - 1.0;
    detStr = uSeatDetail.y;
  } else if (uZoneId == 1) {
    vec4 dF = texture(uDetailZone, vUV * uFrameDetail.x);
    float hF = dF.a - 0.5;
    albedo = uFrameColor * (1.0 + hF * uFrameDetail.z * 1.8);
    rough = clamp(uFramePbr.x - hF * uFrameDetail.w, 0.12, 0.95);
    metal = uFramePbr.y;
    cc = uFramePbr.z;
    ccRough = uFramePbr.w;
    detNts = dF.xyz * 2.0 - 1.0;
    detStr = uFrameDetail.y;
  } else if (uZoneId == 7) {
    vec4 dS = texture(uDetailZone, vUV * uSpineDetail.x);
    float hS = dS.a - 0.5;
    albedo = uSpineColor * (1.0 + hS * uSpineDetail.z * 1.8);
    rough = clamp(uSpinePbr.x - hS * uSpineDetail.w, 0.10, 0.94);
    metal = uSpinePbr.y;
    cc = uSpinePbr.z;
    ccRough = uSpinePbr.w;
    detNts = dS.xyz * 2.0 - 1.0;
    detStr = uSpineDetail.y;
  } else if (uZoneId == 2) {
    vec4 dB = texture(uDetailZone, vUV * uBaseDetail.x);
    float hB = dB.a - 0.5;
    albedo = uBaseColor * (1.0 + hB * uBaseDetail.z * 1.6);
    rough = clamp(uBasePbr.x - hB * uBaseDetail.w, 0.06, 0.92);
    metal = uBasePbr.y;
    cc = uBasePbr.z;
    ccRough = uBasePbr.w;
    detNts = dB.xyz * 2.0 - 1.0;
    detStr = uBaseDetail.y;
  } else if (uZoneId == 3) {
    albedo = vec3(0.025, 0.028, 0.033);
    rough = 0.42;
    metal = 0.36;
  } else if (uZoneId == 4) {
    albedo = uYokeColor;
    rough = uYokePbr.x;
    metal = uYokePbr.y;
  } else if (uZoneId == 5) {
    albedo = vec3(0.024, 0.026, 0.030);
    rough = 0.58;
    metal = 0.0;
  } else if (uZoneId == 8) {
    albedo = vec3(0.86, 0.88, 0.91);
    rough = 0.10;
    metal = 0.98;
  } else if (uZoneId == 9) {
    vec4 dP = texture(uDetailZone, vUV * 16.0);
    float hP = dP.a - 0.5;
    albedo = vec3(0.030, 0.033, 0.038) * (1.0 + hP * 0.05);
    rough = clamp(0.54 - hP * 0.06, 0.32, 0.78);
    metal = 0.02;
    detNts = dP.xyz * 2.0 - 1.0;
    detStr = 0.14;
  } else {
    // Zone 6: Anti-aliased breathable elastomeric suspension mesh
    vec2 cellFreq = vec2(390.0, 290.0);
    vec2 p = vUV * cellFreq;
    vec2 fw = fwidth(p);
    float row = floor(p.y);
    vec2 f = vec2(fract(p.x + mod(row, 2.0) * 0.5) - 0.5, fract(p.y) - 0.5);

    float openScale = uMeshPbr.w;
    vec2 rad = abs(f) / vec2(0.32 * openScale * 2.0, 0.35 * openScale * 2.0);
    float holeDist = pow(rad.x, 2.4) + pow(rad.y, 2.4);
    float aaWidth = clamp(max(fw.x, fw.y) * 1.45, 0.05, 0.65);
    float cov = smoothstep(0.86 - aaWidth, 0.86 + aaWidth, holeDist);

    float ribBand = 0.90 + 0.10 * cos(f.y * PI * 2.0);
    float crossShadow = 0.88 + 0.12 * cos(f.x * PI * 2.0);
    float farBlend = smoothstep(0.45, 1.35, max(fw.x, fw.y));
    float baseCov = mix(cov, 0.62, farBlend);

    vec3 Vview = normalize(uCamPos - vWorldPos);
    float grazing = pow(1.0 - abs(dot(Ngeom, Vview)), 2.0);
    alpha = clamp(baseCov + grazing * 0.28 * (1.0 - baseCov), 0.10, 0.96);

    albedo = uMeshColor * ribBand * crossShadow;
    rough = uMeshPbr.x;
    metal = uMeshPbr.y;
    sheen = uMeshPbr.z;
    sheenCol = uMeshSheenCol;
    detNts = normalize(vec3(-sin(f.x * PI * 2.0) * 0.25, -sin(f.y * PI * 2.0) * 0.30, 1.0));
    detStr = (1.0 - farBlend) * 0.38;
    ao = mix(0.62, 1.0, aoRaw);
  }

  vec3 combTs = normalize(vec3(detNts.xy * detStr, 1.0));
  vec3 N = normalize(TBN * combTs);

  vec3 V = normalize(uCamPos - vWorldPos);
  float NoV = max(dot(N, V), 0.001);

  vec3 Lkey = normalize(vec3(0.46, 0.80, 0.39));
  vec3 Lfill = normalize(vec3(-0.78, 0.38, 0.49));
  vec3 Lrim = normalize(vec3(-0.18, 0.56, -0.81));

  float shadow = sampleShadow(vShadowCoord, Ngeom, Lkey);

  vec3 Lo = vec3(0.0);
  Lo += evalDirectLight(N, V, Lkey, vec3(2.15, 2.08, 1.98), albedo, rough, metal, sheen, sheenCol, cc, ccRough) * mix(0.24, 1.0, shadow);
  Lo += evalDirectLight(N, V, Lfill, vec3(0.68, 0.73, 0.80), albedo, rough, metal, sheen, sheenCol, cc, ccRough);
  Lo += evalDirectLight(N, V, Lrim, vec3(1.10, 1.13, 1.18), albedo, rough, metal, sheen, sheenCol, cc, ccRough);

  vec3 F0 = mix(vec3(0.04), albedo, metal);
  vec3 F = F_SchlickRoughness(NoV, F0, rough);
  vec3 kD = (1.0 - F) * (1.0 - metal);

  vec3 irradiance = sampleEnv(N, 1.0);
  vec3 diffuseIBL = irradiance * albedo * kD;

  vec3 R = reflect(-V, N);
  vec3 prefiltered = sampleEnv(R, rough);
  vec2 brdf = envBRDFApprox(rough, NoV);
  float specAO = clamp(pow(NoV + ao, exp2(-16.0 * rough - 1.0)) - 1.0 + ao, 0.0, 1.0);
  vec3 specularIBL = prefiltered * (F0 * brdf.x + brdf.y) * specAO;

  vec3 sheenIBL = sheen * sheenCol * irradiance * pow(1.0 - NoV, 2.6) * 0.28;
  vec3 ccIBL = vec3(0.0);
  if (cc > 0.001) {
    float fcc = 0.04 + 0.96 * pow(1.0 - NoV, 5.0);
    ccIBL = sampleEnv(R, ccRough) * fcc * cc * specAO * 0.65;
  }

  vec3 color = Lo + (diffuseIBL + sheenIBL) * ao + specularIBL + ccIBL;
  color = acesToneMap(color * 0.94);
  color = pow(color, vec3(1.0 / 2.2));
  fragColor = vec4(color, alpha);
}`;

const FLOOR_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPosition;
uniform mat4 uViewProj;
uniform mat4 uLightVP;
out vec3 vWorldPos;
out vec4 vShadowCoord;
void main() {
  vec4 wp = vec4(aPosition, 1.0);
  vWorldPos = wp.xyz;
  vShadowCoord = uLightVP * wp;
  gl_Position = uViewProj * wp;
}`;

const FLOOR_FS = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 vWorldPos;
in vec4 vShadowCoord;
uniform sampler2DShadow uShadowMap;
out vec4 fragColor;

float sampleShadowFloor(vec4 sc) {
  vec3 p = sc.xyz / sc.w * 0.5 + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
  vec2 texel = vec2(1.0 / 2048.0);
  const vec2 taps[9] = vec2[9](
    vec2(0.0, 0.0),
    vec2(-1.0, 0.4),  vec2(1.0, -0.4),
    vec2(0.4, 1.0),   vec2(-0.4, -1.0),
    vec2(-2.1, -1.1), vec2(2.1, 1.1),
    vec2(-1.1, 2.1),  vec2(1.1, -2.1)
  );
  float s = 0.0;
  for (int i = 0; i < 9; i++) {
    s += texture(uShadowMap, vec3(p.xy + taps[i] * texel * 1.9, p.z - 0.0012));
  }
  return s / 9.0;
}

void main() {
  float dist = length(vWorldPos.xz);
  float fade = 1.0 - smoothstep(0.65, 2.35, dist);
  if (fade <= 0.001) discard;
  float sh = sampleShadowFloor(vShadowCoord);
  float contact = exp(-dot(vWorldPos.xz, vWorldPos.xz) * 5.2) * 0.24;
  float shadowAmt = clamp((1.0 - sh) * 0.36 + contact, 0.0, 0.55) * fade;
  fragColor = vec4(vec3(0.14, 0.135, 0.125), shadowAmt);
}`;

function evalStudioHDR(dx, dy, dz) {
  const up = Math.max(0, dy);
  const down = Math.max(0, -dy);
  const horizon = Math.exp(-Math.abs(dy) * 7.5);
  let r = 0.42 + 0.36 * up + 0.22 * down - 0.14 * horizon;
  let g = 0.43 + 0.37 * up + 0.21 * down - 0.14 * horizon;
  let b = 0.45 + 0.40 * up + 0.20 * down - 0.12 * horizon;

  const keyDot = Math.max(0, dx * 0.28 + dy * 0.90 + dz * 0.34);
  const keyBox = Math.pow(keyDot, 10.0) * 3.1 + Math.pow(keyDot, 36.0) * 1.4;
  r += keyBox * 1.03; g += keyBox * 1.0; b += keyBox * 0.95;

  const winDot = Math.max(0, -dx * 0.85 + dy * 0.34 + dz * 0.40);
  const winBox = Math.pow(winDot, 12.0) * 2.1;
  r += winBox * 0.92; g += winBox * 0.97; b += winBox * 1.06;

  const rimDot = Math.max(0, -dx * 0.15 + dy * 0.50 - dz * 0.85);
  const rimStrip = Math.pow(rimDot, 14.0) * 2.4;
  r += rimStrip * 0.96; g += rimStrip * 0.98; b += rimStrip * 1.04;

  const fillDot = Math.max(0, dx * 0.86 + dy * 0.20 - dz * 0.46);
  const fillBox = Math.pow(fillDot, 8.0) * 0.95;
  r += fillBox * 1.05; g += fillBox * 0.98; b += fillBox * 0.90;

  return [r, g, b];
}

function cubeDir(face, u, v) {
  let x = 0, y = 0, z = 0;
  if (face === 0) { x = 1; y = -v; z = -u; }
  else if (face === 1) { x = -1; y = -v; z = u; }
  else if (face === 2) { x = u; y = 1; z = v; }
  else if (face === 3) { x = u; y = -1; z = -v; }
  else if (face === 4) { x = u; y = -v; z = 1; }
  else { x = -u; y = -v; z = -1; }
  const inv = 1 / Math.hypot(x, y, z);
  return [x * inv, y * inv, z * inv];
}

function buildStudioCubemap(gl) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_CUBE_MAP, tex);
  const mipSizes = [128, 64, 32, 16, 8];
  const mipBlurs = [0.0, 0.18, 0.42, 0.72, 1.0];

  const dirs = [];
  const cols = [];
  for (let i = 0; i < 96; i++) {
    const y = 1 - (i / 95) * 2;
    const rad = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = 2.39996323 * i;
    const dx = Math.cos(theta) * rad;
    const dz = Math.sin(theta) * rad;
    dirs.push([dx, y, dz]);
    cols.push(evalStudioHDR(dx, y, dz));
  }

  for (let mip = 0; mip < mipSizes.length; mip++) {
    const sz = mipSizes[mip];
    const blur = mipBlurs[mip];
    const power = blur <= 0.01 ? 0 : Math.max(1.2, Math.pow(1.0 - blur * 0.86, 2.2) * 32.0);
    for (let f = 0; f < 6; f++) {
      const data = new Uint8Array(sz * sz * 4);
      for (let py = 0; py < sz; py++) {
        const v = ((py + 0.5) / sz) * 2 - 1;
        for (let px = 0; px < sz; px++) {
          const u = ((px + 0.5) / sz) * 2 - 1;
          const [dx, dy, dz] = cubeDir(f, u, v);
          let r = 0, g = 0, b = 0;
          if (mip === 0) {
            [r, g, b] = evalStudioHDR(dx, dy, dz);
          } else {
            let wsum = 0;
            for (let s = 0; s < dirs.length; s++) {
              const d = dirs[s];
              const dot = Math.max(0, dx * d[0] + dy * d[1] + dz * d[2]);
              if (dot > 0) {
                const w = mip === 4 ? dot : Math.pow(dot, power);
                r += cols[s][0] * w;
                g += cols[s][1] * w;
                b += cols[s][2] * w;
                wsum += w;
              }
            }
            if (wsum > 0) { r /= wsum; g /= wsum; b /= wsum; }
          }
          let cr = r / 6.0, cg = g / 6.0, cb = b / 6.0;
          let m = Math.max(cr, cg, cb, 1e-5);
          m = Math.min(1.0, Math.ceil(m * 255.0) / 255.0);
          const off = (py * sz + px) * 4;
          data[off + 0] = Math.min(255, Math.round((cr / m) * 255));
          data[off + 1] = Math.min(255, Math.round((cg / m) * 255));
          data[off + 2] = Math.min(255, Math.round((cb / m) * 255));
          data[off + 3] = Math.min(255, Math.round(m * 255));
        }
      }
      gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, mip, gl.RGBA, sz, sz, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    }
  }
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_BASE_LEVEL, 0);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAX_LEVEL, mipSizes.length - 1);
  return tex;
}

function compileProgram(gl, vsSrc, fsSrc) {
  const vs = gl.createShader(gl.VERTEX_SHADER);
  gl.shaderSource(vs, vsSrc);
  gl.compileShader(vs);
  if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) throw new Error("VS compile error: " + gl.getShaderInfoLog(vs));
  const fs = gl.createShader(gl.FRAGMENT_SHADER);
  gl.shaderSource(fs, fsSrc);
  gl.compileShader(fs);
  if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) throw new Error("FS compile error: " + gl.getShaderInfoLog(fs));
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error("Program link error: " + gl.getProgramInfoLog(prog));
  return prog;
}

function createTextureFromImage(gl, img) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, img);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

function createTextureFromRGBA(gl, rgba, size) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  return tex;
}

export const CAMERA_PRESETS = {
  hero:   { azimuth: 0.56, elevation: 0.21, distance: 2.68, targetY: 0.59 },
  front:  { azimuth: 0.00, elevation: 0.14, distance: 2.66, targetY: 0.59 },
  side:   { azimuth: 1.56, elevation: 0.14, distance: 2.66, targetY: 0.58 },
  back:   { azimuth: 2.74, elevation: 0.22, distance: 2.66, targetY: 0.59 },
  detail: { azimuth: 0.62, elevation: 0.15, distance: 1.28, targetY: 0.21 },
  reset:  { azimuth: 0.56, elevation: 0.21, distance: 2.68, targetY: 0.59 },
};

export class ChairStudioRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext("webgl2", {
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });
    if (!gl) throw new Error("WebGL2 is not supported in this browser");
    this.gl = gl;

    this.shadowProg = compileProgram(gl, SHADOW_VS, SHADOW_FS);
    this.chairProg = compileProgram(gl, CHAIR_VS, CHAIR_FS);
    this.floorProg = compileProgram(gl, FLOOR_VS, FLOOR_FS);
    this.envCubemap = buildStudioCubemap(gl);

    this.shadowSize = 2048;
    this.shadowTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, this.shadowSize, this.shadowSize, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    this.shadowFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTex, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    const floorVerts = new Float32Array([
      -3.0, -0.001, -3.0,  3.0, -0.001, -3.0,  3.0, -0.001, 3.0,
      -3.0, -0.001, -3.0,  3.0, -0.001,  3.0, -3.0, -0.001, 3.0,
    ]);
    this.floorVao = gl.createVertexArray();
    gl.bindVertexArray(this.floorVao);
    const fb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, fb);
    gl.bufferData(gl.ARRAY_BUFFER, floorVerts, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    const lEye = [0.46 * 2.5, 0.80 * 2.5 + 0.55, 0.39 * 2.5];
    this.lightVP = mul4(ortho(-0.92, 0.92, -0.92, 0.92, 0.2, 5.5), lookAt(lEye, [0, 0.50, 0], [0, 1, 0]));

    this.detailTex = {};
    for (const pat of ["leather", "wool", "weave", "brushed", "polymer"]) {
      const d = getDetailTextureData(pat, 128);
      this.detailTex[pat] = createTextureFromRGBA(gl, d.rgba, d.size);
    }

    this.cam = { ...CAMERA_PRESETS.hero };
    this.camTarget = { ...CAMERA_PRESETS.hero };
    this.autoSpin = false;
    this.activeConfig = null;
    this.lastVariantSig = "";
    this.shadowDirty = true;
    this.meshes = [];

    this._cacheUniforms();
    this._setupPointerControls();
  }

  _cacheUniforms() {
    const gl = this.gl;
    const p = this.chairProg;
    const names = [
      "uViewProj", "uLightVP", "uModel", "uNormalMat", "uCamPos", "uZoneId",
      "uSeatColor", "uSeatPbr", "uSeatSheenCol", "uSeatDetail",
      "uFrameColor", "uFramePbr", "uFrameDetail",
      "uSpineColor", "uSpinePbr", "uSpineDetail",
      "uBaseColor", "uBasePbr", "uBaseDetail",
      "uYokeColor", "uYokePbr",
      "uMeshColor", "uMeshPbr", "uMeshSheenCol",
      "uAO", "uDetailSeat", "uDetailZone", "uEnvMap", "uShadowMap",
    ];
    this.uChair = {};
    for (const n of names) this.uChair[n] = gl.getUniformLocation(p, n);

    this.uShadow = {
      uLightVP: gl.getUniformLocation(this.shadowProg, "uLightVP"),
      uModel: gl.getUniformLocation(this.shadowProg, "uModel"),
    };
    this.uFloor = {
      uViewProj: gl.getUniformLocation(this.floorProg, "uViewProj"),
      uLightVP: gl.getUniformLocation(this.floorProg, "uLightVP"),
      uShadowMap: gl.getUniformLocation(this.floorProg, "uShadowMap"),
    };
  }

  loadChair(parsed, aoImg) {
    const gl = this.gl;
    this.texAO = createTextureFromImage(gl, aoImg);

    const ZONE_MAP = {
      seat: 0,
      frame: 1,
      base: 2,
      mechanism: 3,
      caster_yoke: 4,
      caster_wheel: 5,
      mesh: 6,
      spine: 7,
      chrome: 8,
      arm_pad: 9,
    };

    const cx = parsed.bounds.center[0];
    const cz = parsed.bounds.center[2];
    const minY = parsed.bounds.min[1];
    const centerMat = new Float32Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
      -cx, -minY, -cz, 1,
    ]);

    this.meshes = parsed.drawItems.map((item) => {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);

      const bindAttrib = (loc, data, size) => {
        const b = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, b);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      };

      const nCount = item.position.length / 3;
      bindAttrib(0, item.position, 3);
      bindAttrib(1, item.normal || new Float32Array(nCount * 3), 3);
      bindAttrib(2, item.uv || new Float32Array(nCount * 2), 2);
      bindAttrib(3, item.tangent || new Float32Array(nCount * 4), 4);
      bindAttrib(4, item.uv1 || item.uv || new Float32Array(nCount * 2), 2);

      const ib = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, item.indices, gl.STATIC_DRAW);
      const idxType = item.indices instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
      gl.bindVertexArray(null);

      const model = mul4(centerMat, item.worldMatrix);
      const nMat = normalMat3(model);
      const zoneId = ZONE_MAP[item.zone] ?? 3;

      return {
        vao,
        idxCount: item.indices.length,
        idxType,
        model,
        nMat,
        zoneId,
        tris: item.tris,
        isMesh: zoneId === 6,
        variantGroup: item.variantGroup,
        variantValue: item.variantValue,
      };
    });

    this.shadowDirty = true;
  }

  setConfig(cfg) {
    this.activeConfig = cfg;
    const sig = `${cfg.headrest}|${cfg.baseStyle}|${cfg.casterStyle}`;
    if (sig !== this.lastVariantSig) {
      this.lastVariantSig = sig;
      this.shadowDirty = true;
    }
  }

  getActiveTriangleCount() {
    if (!this.activeConfig) return 0;
    let total = 0;
    for (const m of this.meshes) {
      if (isVariantActive(m.variantGroup, m.variantValue, this.activeConfig)) {
        total += m.tris;
      }
    }
    return total;
  }

  setAutoSpin(on) {
    this.autoSpin = Boolean(on);
  }

  setPose(name, instant = false) {
    const p = CAMERA_PRESETS[name] || CAMERA_PRESETS.hero;
    this.camTarget = { ...p };
    if (instant) {
      this.cam = { ...p };
    }
  }

  setCameraView(view, instant = true) {
    const p = { ...this.camTarget, ...view };
    this.camTarget = p;
    if (instant) {
      this.cam = { ...p };
    }
  }

  zoomBy(factor) {
    this.camTarget.distance = Math.min(3.8, Math.max(0.92, this.camTarget.distance / factor));
  }

  _setupPointerControls() {
    const el = this.canvas;
    let dragging = false;
    let mode = "orbit";
    let lx = 0, ly = 0;
    const pointers = new Map();
    let pinchDist = 0;

    const notifyInteract = () => {
      if (this.onInteract) this.onInteract();
    };

    el.addEventListener("contextmenu", (e) => e.preventDefault());

    el.addEventListener("pointerdown", (e) => {
      el.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      dragging = true;
      mode = e.button === 2 || e.shiftKey ? "pan" : "orbit";
      lx = e.clientX;
      ly = e.clientY;
      if (this.autoSpin) {
        this.autoSpin = false;
        if (this.onSpinStop) this.onSpinStop();
      }
      notifyInteract();
      if (pointers.size === 2) {
        const pts = Array.from(pointers.values());
        pinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      }
    });

    el.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const pts = Array.from(pointers.values());
        const d = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (pinchDist > 0) {
          const scale = pinchDist / Math.max(10, d);
          this.camTarget.distance = Math.min(3.8, Math.max(0.92, this.camTarget.distance * scale));
        }
        pinchDist = d;
        return;
      }
      const dx = e.clientX - lx;
      const dy = e.clientY - ly;
      lx = e.clientX;
      ly = e.clientY;
      if (mode === "orbit") {
        this.camTarget.azimuth -= dx * 0.0075;
        this.camTarget.elevation = Math.min(1.22, Math.max(-0.22, this.camTarget.elevation + dy * 0.0065));
      } else {
        this.camTarget.targetY = Math.min(0.95, Math.max(0.16, this.camTarget.targetY + dy * 0.0018));
      }
    });

    const endPtr = (e) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinchDist = 0;
      if (pointers.size === 0) dragging = false;
    };
    el.addEventListener("pointerup", endPtr);
    el.addEventListener("pointercancel", endPtr);

    el.addEventListener("wheel", (e) => {
      e.preventDefault();
      notifyInteract();
      const factor = 1 + Math.sign(e.deltaY) * 0.09;
      this.camTarget.distance = Math.min(3.8, Math.max(0.92, this.camTarget.distance * factor));
    }, { passive: false });

    el.addEventListener("dblclick", () => {
      this.setPose("hero");
    });
  }

  _renderShadowMap() {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.viewport(0, 0, this.shadowSize, this.shadowSize);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.CULL_FACE);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.shadowProg);
    gl.uniformMatrix4fv(this.uShadow.uLightVP, false, this.lightVP);
    for (const m of this.meshes) {
      if (!isVariantActive(m.variantGroup, m.variantValue, this.activeConfig)) continue;
      gl.uniformMatrix4fv(this.uShadow.uModel, false, m.model);
      gl.bindVertexArray(m.vao);
      gl.drawElements(gl.TRIANGLES, m.idxCount, m.idxType, 0);
    }
    gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.shadowDirty = false;
  }

  resizeToDisplay(maxDpr = 2) {
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  renderFrame(dt = 0.016) {
    if (!this.meshes.length || !this.activeConfig) return;
    if (this.autoSpin) {
      this.camTarget.azimuth += dt * 0.34;
    }
    const damp = 1 - Math.exp(-dt * 9.5);
    this.cam.azimuth += (this.camTarget.azimuth - this.cam.azimuth) * damp;
    this.cam.elevation += (this.camTarget.elevation - this.cam.elevation) * damp;
    this.cam.distance += (this.camTarget.distance - this.cam.distance) * damp;
    this.cam.targetY += (this.camTarget.targetY - this.cam.targetY) * damp;

    this._drawScene(this.canvas.width, this.canvas.height);
  }

  _drawScene(width, height) {
    const gl = this.gl;
    if (this.shadowDirty) this._renderShadowMap();

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const aspect = width / Math.max(1, height);
    const portraitBoost = aspect < 0.95 ? 1.0 + (0.95 - aspect) * 0.45 : 1.0;
    const proj = perspective((36 * Math.PI) / 180, aspect, 0.05, 25.0);
    const r = this.cam.distance * portraitBoost;
    const el = this.cam.elevation;
    const az = this.cam.azimuth;
    const eye = [
      r * Math.cos(el) * Math.sin(az),
      this.cam.targetY + r * Math.sin(el),
      r * Math.cos(el) * Math.cos(az),
    ];
    const view = lookAt(eye, [0, this.cam.targetY, 0], [0, 1, 0]);
    const vp = mul4(proj, view);

    // 1. Studio floor shadow
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.CULL_FACE);

    gl.useProgram(this.floorProg);
    gl.uniformMatrix4fv(this.uFloor.uViewProj, false, vp);
    gl.uniformMatrix4fv(this.uFloor.uLightVP, false, this.lightVP);
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.uniform1i(this.uFloor.uShadowMap, 7);
    gl.bindVertexArray(this.floorVao);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    const cfg = this.activeConfig;
    const activeMeshes = this.meshes.filter((m) => isVariantActive(m.variantGroup, m.variantValue, cfg));

    const sat = cfg.seat;
    const frm = cfg.frame;
    const spn = cfg.spine;
    const bas = cfg.base;
    const msh = cfg.mesh;
    const yok = cfg.syncYokes ? bas : { color: [0.16, 0.17, 0.19], roughness: 0.36, metallic: 0.48 };

    const u = this.uChair;
    gl.useProgram(this.chairProg);
    gl.uniformMatrix4fv(u.uViewProj, false, vp);
    gl.uniformMatrix4fv(u.uLightVP, false, this.lightVP);
    gl.uniform3fv(u.uCamPos, eye);

    const lin3 = (c) => [srgbToLin(c[0]), srgbToLin(c[1]), srgbToLin(c[2])];
    gl.uniform3fv(u.uSeatColor, lin3(sat.color));
    gl.uniform4f(u.uSeatPbr, sat.roughness, sat.metallic, sat.sheen || 0, sat.clearcoat || 0);
    gl.uniform3fv(u.uSeatSheenCol, lin3(sat.sheenColor || sat.color));
    gl.uniform4f(u.uSeatDetail, sat.tileScale, sat.normalStrength, sat.albedoVar, sat.roughVar);

    gl.uniform3fv(u.uFrameColor, lin3(frm.color));
    gl.uniform4f(u.uFramePbr, frm.roughness, frm.metallic, frm.clearcoat || 0, frm.clearcoatRoughness || 0.44);
    gl.uniform4f(u.uFrameDetail, frm.tileScale, frm.normalStrength, frm.albedoVar, frm.roughVar);

    gl.uniform3fv(u.uSpineColor, lin3(spn.color));
    gl.uniform4f(u.uSpinePbr, spn.roughness, spn.metallic, spn.clearcoat || 0, spn.clearcoatRoughness || 0.40);
    gl.uniform4f(u.uSpineDetail, spn.tileScale, spn.normalStrength, spn.albedoVar, spn.roughVar);

    gl.uniform3fv(u.uBaseColor, lin3(bas.color));
    gl.uniform4f(u.uBasePbr, bas.roughness, bas.metallic, bas.clearcoat || 0, bas.clearcoatRoughness || 0.4);
    gl.uniform4f(u.uBaseDetail, bas.tileScale, bas.normalStrength, bas.albedoVar, bas.roughVar);

    gl.uniform3fv(u.uYokeColor, lin3(yok.color));
    gl.uniform2f(u.uYokePbr, yok.roughness, yok.metallic);

    gl.uniform3fv(u.uMeshColor, lin3(msh.color));
    gl.uniform4f(u.uMeshPbr, msh.roughness, msh.metallic, msh.sheen || 0.4, msh.openness || 0.48);
    gl.uniform3fv(u.uMeshSheenCol, lin3(msh.sheenColor || msh.color));

    const bindTex2D = (unit, tex, loc) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(loc, unit);
    };

    bindTex2D(2, this.texAO, u.uAO);
    bindTex2D(3, this.detailTex[sat.pattern] || this.detailTex.weave, u.uDetailSeat);
    bindTex2D(7, this.shadowTex, u.uShadowMap);
    gl.activeTexture(gl.TEXTURE8);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.envCubemap);
    gl.uniform1i(u.uEnvMap, 8);

    // 2. Pass 1: Opaque structural & upholstery parts
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);

    for (const m of activeMeshes) {
      if (m.isMesh) continue;
      const pat = m.zoneId === 1 ? frm.pattern : m.zoneId === 7 ? spn.pattern : m.zoneId === 2 ? bas.pattern : "polymer";
      bindTex2D(4, this.detailTex[pat] || this.detailTex.polymer, u.uDetailZone);
      gl.uniform1i(u.uZoneId, m.zoneId);
      gl.uniformMatrix4fv(u.uModel, false, m.model);
      gl.uniformMatrix3fv(u.uNormalMat, false, m.nMat);
      gl.bindVertexArray(m.vao);
      gl.drawElements(gl.TRIANGLES, m.idxCount, m.idxType, 0);
    }

    // 3. Pass 2: Double-sided breathable translucent suspension mesh
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.disable(gl.CULL_FACE);
    for (const m of activeMeshes) {
      if (!m.isMesh) continue;
      gl.uniform1i(u.uZoneId, m.zoneId);
      gl.uniformMatrix4fv(u.uModel, false, m.model);
      gl.uniformMatrix3fv(u.uNormalMat, false, m.nMat);
      gl.bindVertexArray(m.vao);
      gl.drawElements(gl.TRIANGLES, m.idxCount, m.idxType, 0);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }
}
