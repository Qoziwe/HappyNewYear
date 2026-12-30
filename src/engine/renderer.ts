import {
  CameraParams,
  RGB,
  Vec3,
  clamp,
  computeThreePointLighting,
  projectPoint,
  rgbToCss,
  rotX,
  rotY,
  shadeColor,
} from './math3d';
import { FireworkParticle, FireworkRocket } from './fireworks';
import {
  FloatingWord,
  ScenePoint,
  SnowParticle,
  computeAssemblyProgress,
  sampleCometPoints,
} from './treeScene';

export interface RenderOptions {
  width: number;
  height: number;
  timeSec: number;
  buildProgress: number; // 0..1 tree assembly
  yaw: number;
  pitch: number;
  zoom?: number;
  centerYRatio?: number;
  pulseBoost?: number; // optional beat/click highlight boost (0..1)
  treePoints: ScenePoint[];
  floatingWords: FloatingWord[];
  snow: SnowParticle[];
  fireworks: FireworkParticle[];
  rockets?: FireworkRocket[];
}

interface DrawItem {
  sx: number;
  sy: number;
  depth: number;
  text: string;
  sizePx: number;
  color: RGB;
  alpha: number;
  bold: boolean;
}

const FONT_BUCKET = [6, 7, 8, 9, 10, 11, 13];

function quantizeFontSize(px: number): number {
  let best = FONT_BUCKET[0];
  let bestDiff = Math.abs(px - best);
  for (let i = 1; i < FONT_BUCKET.length; i += 1) {
    const diff = Math.abs(px - FONT_BUCKET[i]);
    if (diff < bestDiff) {
      best = FONT_BUCKET[i];
      bestDiff = diff;
    }
  }
  return best;
}

export function renderAsciiScene(
  ctx: CanvasRenderingContext2D,
  opts: RenderOptions
): void {
  const {
    width,
    height,
    timeSec,
    buildProgress,
    yaw,
    pitch,
    zoom = 1,
    centerYRatio = 0.51,
    pulseBoost = 0,
    treePoints,
    floatingWords,
    snow,
    fireworks,
    rockets = [],
  } = opts;

  // Pure void black background matching reference kinet.dev aesthetic
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, width, height);

  const minDim = Math.min(width, height);
  const scaleFactor = clamp((minDim / 720) * zoom, 0.55, 1.85);
  const cam: CameraParams = {
    camZ: 920,
    focal: 940 * scaleFactor,
    cx: width * 0.5,
    cy: height * centerYRatio,
  };

  const drawList: DrawItem[] = [];

  // Helper to transform a 3D world point with camera yaw + pitch
  const transformPos = (p: Vec3): Vec3 => rotX(rotY(p, yaw), pitch);

  // 1. Falling 3D ASCII Snow
  for (let i = 0; i < snow.length; i += 1) {
    const s = snow[i];
    const wrappedY = ((s.y + timeSec * s.fallSpeed + 390) % 780) - 390;
    const swayX = s.x + Math.sin(timeSec * s.swaySpeed + s.phase) * s.swayAmp;
    const world = transformPos({ x: swayX, y: wrappedY, z: s.z });
    const proj = projectPoint(world, cam);
    if (!proj.visible) continue;
    if (proj.sx < -20 || proj.sx > width + 20 || proj.sy < -20 || proj.sy > height + 20) continue;

    const depthAlpha = clamp(1.25 - proj.depth / 1280, 0.12, 1);
    drawList.push({
      sx: proj.sx,
      sy: proj.sy,
      depth: proj.depth,
      text: s.char,
      sizePx: quantizeFontSize(9 * proj.scale),
      color: { r: 205, g: 228, b: 250 },
      alpha: s.alpha * depthAlpha,
      bold: false,
    });
  }

  // 2. Ambient Floating Vocabulary Words (signature kinet.dev atmospheric layer)
  for (let i = 0; i < floatingWords.length; i += 1) {
    const fw = floatingWords[i];
    const driftY = Math.sin(timeSec * fw.driftSpeed + fw.phase) * fw.driftAmp;
    const driftX = Math.cos(timeSec * fw.driftSpeed * 0.7 + fw.phase) * (fw.driftAmp * 0.65);
    const world = transformPos({
      x: fw.basePos.x + driftX,
      y: fw.basePos.y + driftY,
      z: fw.basePos.z,
    });
    const proj = projectPoint(world, cam);
    if (!proj.visible) continue;
    if (proj.sx < -80 || proj.sx > width + 80 || proj.sy < -30 || proj.sy > height + 30) continue;

    const depthFade = clamp(1.2 - proj.depth / 1300, 0.14, 0.92);
    const breathe = 0.78 + 0.22 * Math.sin(timeSec * 1.4 + fw.phase);
    drawList.push({
      sx: proj.sx,
      sy: proj.sy,
      depth: proj.depth,
      text: fw.word,
      sizePx: quantizeFontSize(fw.size * proj.scale * 0.92),
      color: fw.tint,
      alpha: fw.alpha * depthFade * breathe,
      bold: false,
    });
  }

  // 3. Main 3D New Year Tree Point Cloud
  const starSpin = timeSec * 0.95;
  for (let i = 0; i < treePoints.length; i += 1) {
    const pt = treePoints[i];
    const assembly = computeAssemblyProgress(pt, buildProgress);
    if (assembly.opacity <= 0.01) continue;

    let px = pt.pos.x;
    let py = pt.pos.y;
    let pz = pt.pos.z;
    let nx = pt.normal.x;
    let ny = pt.normal.y;
    let nz = pt.normal.z;

    // Gentle independent crystalline spin on the crowning North Star
    if (pt.layer === 'star') {
      const spun = rotY({ x: px, y: 0, z: pz }, starSpin);
      const spunN = rotY({ x: nx, y: ny, z: nz }, starSpin);
      px = spun.x;
      pz = spun.z;
      nx = spunN.x;
      ny = spunN.y;
      nz = spunN.z;
    }

    // Subtle organic wind breath on pine boughs & garland
    const sway =
      pt.layer === 'pine' || pt.layer === 'snowTip'
        ? Math.sin(timeSec * 1.35 + pt.phase) * 1.6
        : 0;

    const assembledPos: Vec3 = {
      x: px * assembly.popScale + sway,
      y: py + assembly.yOffset,
      z: pz * assembly.popScale,
    };

    const worldPos = transformPos(assembledPos);
    const worldNormal = transformPos({ x: nx, y: ny, z: nz });
    const proj = projectPoint(worldPos, cam);
    if (!proj.visible) continue;

    // Travelling golden twinkle wave along garlands, ornaments, and star
    let twinkle = 0;
    if (pt.layer === 'garland') {
      twinkle = Math.pow(Math.max(0, Math.sin(timeSec * 3.8 - pt.phase)), 3) * 0.55;
    } else if (pt.layer === 'star') {
      twinkle = (0.5 + 0.5 * Math.sin(timeSec * 4.5 + pt.phase)) * 0.45;
    } else if (pt.layer === 'ornament') {
      twinkle = Math.pow(Math.max(0, Math.sin(timeSec * 2.4 + pt.phase)), 4) * 0.35;
    }

    const intensity = computeThreePointLighting(
      worldNormal,
      pt.emissive + twinkle + pulseBoost * 0.25
    );
    const rimHighlight = pt.layer === 'snowTip' || pt.layer === 'star' ? 0.24 : 0.04;
    const shaded = shadeColor(pt.baseColor, intensity, rimHighlight);

    const depthAlpha = clamp(1.38 - proj.depth / 1220, 0.24, 1);
    const baseFont = pt.sizeTier === 3 ? 9.5 : pt.sizeTier === 2 ? 8.2 : 6.8;

    drawList.push({
      sx: proj.sx,
      sy: proj.sy,
      depth: proj.depth,
      text: pt.char,
      sizePx: quantizeFontSize(baseFont * proj.scale),
      color: shaded,
      alpha: assembly.opacity * depthAlpha,
      bold: pt.layer === 'star' || pt.layer === 'garland' || twinkle > 0.32,
    });
  }

  // 4. Orbiting Luminous Winter Comet / Frost-Moth Spirit
  const cometSamples = sampleCometPoints(timeSec);
  for (let i = 0; i < cometSamples.length; i += 1) {
    const c = cometSamples[i];
    const world = transformPos(c.pos);
    const proj = projectPoint(world, cam);
    if (!proj.visible) continue;

    drawList.push({
      sx: proj.sx,
      sy: proj.sy,
      depth: proj.depth,
      text: c.char,
      sizePx: quantizeFontSize(c.size * proj.scale),
      color: c.color,
      alpha: c.alpha,
      bold: c.isHead,
    });
  }

  // 5. Rising 3D ASCII Firework Rockets
  for (let i = 0; i < rockets.length; i += 1) {
    const r = rockets[i];
    const world = transformPos(r.pos);
    const proj = projectPoint(world, cam);
    if (!proj.visible) continue;

    drawList.push({
      sx: proj.sx,
      sy: proj.sy,
      depth: proj.depth,
      text: '^',
      sizePx: quantizeFontSize(12 * proj.scale),
      color: { r: 255, g: 250, b: 224 },
      alpha: 0.96,
      bold: true,
    });
  }

  // 6. Interactive 3D ASCII Fireworks Bursts
  for (let i = 0; i < fireworks.length; i += 1) {
    const f = fireworks[i];
    const world = transformPos(f.pos);
    const proj = projectPoint(world, cam);
    if (!proj.visible) continue;

    const lifeFrac = clamp(1 - f.age / f.life, 0, 1);
    const flicker = f.isSparkle
      ? 0.72 + 0.28 * Math.sin(f.age * 30 + i)
      : 0.88 + 0.12 * Math.sin(f.age * 18 + i);
    const baseAlpha = f.isCore
      ? Math.pow(lifeFrac, 0.5)
      : Math.pow(lifeFrac, 0.58) * flicker;

    drawList.push({
      sx: proj.sx,
      sy: proj.sy,
      depth: proj.depth,
      text: f.char,
      sizePx: quantizeFontSize(f.size * proj.scale * (0.85 + lifeFrac * 0.35)),
      color: f.color,
      alpha: clamp(baseAlpha, 0, 1),
      bold: f.isCore || f.isSparkle || lifeFrac > 0.35,
    });
  }

  // Painter's algorithm: draw farthest depth first so closer characters occlude naturally
  drawList.sort((a, b) => b.depth - a.depth);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  let lastFont = '';
  for (let i = 0; i < drawList.length; i += 1) {
    const item = drawList[i];
    if (item.alpha < 0.03) continue;
    const fontStr = `${item.bold ? '700' : '400'} ${item.sizePx}px "JetBrains Mono", monospace`;
    if (fontStr !== lastFont) {
      ctx.font = fontStr;
      lastFont = fontStr;
    }
    ctx.fillStyle = rgbToCss(item.color, item.alpha);
    ctx.fillText(item.text, item.sx, item.sy);
  }
}
