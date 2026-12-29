/**
 * Homepage Three.js scene: a three-row curved marquee of gallery covers.
 * Rows 1 & 3 drift left→right, the middle row drifts right→left (one row on
 * phones). Three.js alone draws the curved cards (vertex shader bend); GSAP
 * tweens hover lift, intro fade and the reference-style expand/collapse morph.
 * Auto motion pauses on hover/focus or via the explicit Pause button; the
 * scene stays alive across ClientRouter gallery visits (pause/resume).
 */
import * as THREE from 'three';
import { gsap } from 'gsap';

export interface ReelSceneOptions {
  canvas: HTMLCanvasElement;
  covers: string[];
  /** Optional card titles, drawn on the fallback artwork if a cover fails to load. */
  labels?: string[];
  onProgress?: (progress: number) => void;
  onHover?: (index: number) => void;
  onSelect?: (index: number) => void;
  onContextLost?: () => void;
}

export interface ReelScene {
  /** Reference-style zoom: the card's four corners morph to the viewport. */
  expand(index: number): Promise<void>;
  /** Reverse of expand: morph back to the card slot in its marquee row. */
  collapse(): Promise<void>;
  /** Centre a card in its row (used for keyboard/HUD selection while paused). */
  ensureVisible(index: number): void;
  /** Pause/resume automatic marquee motion. */
  setAutoPaused(paused: boolean): void;
  /** Pause/resume rendering (used while a gallery page is open). */
  pause(): void;
  resume(): void;
  isExpanded(): boolean;
  dispose(): void;
}

const VERTEX_SHADER = /* glsl */ `
  uniform vec4 uCorners;
  uniform float uCurve;
  uniform float uVertical;
  uniform float uOpacity;

  varying vec2 vUv;
  varying float vOpacity;
  varying float vMorph;

  void main() {
    vUv = uv;
    vOpacity = uOpacity;

    vec4 world = modelMatrix * vec4(position, 1.0);
    // bend each row/column away from the camera as cards move off-centre
    float bend = mix(world.x * world.x, world.y * world.y, uVertical);
    world.z += bend * uCurve;

    vec4 cardClip = projectionMatrix * viewMatrix * world;

    // reference-style per-corner morph: x/y = bottom-left/right, z/w = top-left/right
    float bottom = mix(uCorners.x, uCorners.y, uv.x);
    float top = mix(uCorners.z, uCorners.w, uv.x);
    float progress = mix(bottom, top, uv.y);
    vMorph = progress;

    vec4 fullClip = vec4(uv.x * 2.0 - 1.0, uv.y * 2.0 - 1.0, 0.0, 1.0);
    gl_Position = mix(cardClip, fullClip, progress);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uTexture;
  uniform float uCardAspect;
  uniform float uScreenAspect;
  uniform float uEdgeFade;

  varying vec2 vUv;
  varying float vOpacity;
  varying float vMorph;

  float roundedBoxSDF(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + r;
    return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
  }

  void main() {
    float m = smoothstep(0.0, 1.0, vMorph);
    float aspect = mix(uCardAspect, uScreenAspect, m);
    float radius = mix(0.055, 0.0, m);
    vec2 p = (vUv - 0.5) * vec2(aspect, 1.0);
    vec2 halfSize = vec2(aspect * 0.5, 0.5);
    float dist = roundedBoxSDF(p, halfSize, radius);
    float alpha = 1.0 - smoothstep(-0.0015, 0.0015, dist);

    vec4 tex = texture2D(uTexture, vUv);
    // Photographs keep their true source colours: render the exact scene-linear
    // sample and only use alpha for rounded edge, fullscreen morph and fade.
    gl_FragColor = vec4(tex.rgb, tex.a * vOpacity * alpha * uEdgeFade);
    // Encode linear texture values back to sRGB so WebGL cards match the source
    // image (and the detail-page cover) pixel for pixel.
    #include <colorspace_fragment>
  }
`;

const SHADOW_VERTEX_SHADER = /* glsl */ `
  uniform float uCurve;
  uniform float uVertical;

  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec4 world = modelMatrix * vec4(position, 1.0);
    float bend = mix(world.x * world.x, world.y * world.y, uVertical);
    world.z += bend * uCurve;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const SHADOW_FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;
  uniform float uShadowAlpha;

  varying vec2 vUv;

  float roundedBoxSDF(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + r;
    return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
  }

  void main() {
    vec2 p = vUv - 0.5;
    float dist = roundedBoxSDF(p, vec2(0.36, 0.32), 0.06);
    float alpha = 1.0 - smoothstep(-0.015, 0.085, dist);
    alpha = pow(alpha, 1.8) * uShadowAlpha * uOpacity;
    gl_FragColor = vec4(0.06, 0.05, 0.04, alpha);
  }
`;

const CARD_ASPECT = 9 / 16; // height / width → 16:9 landscape cards
const CAMERA_Z = 9;
const CAMERA_Y = -0.34; // lifts the rows slightly so the HUD never overlaps cards
const CURVE = -0.055;

const FALLBACK_PALETTES: Array<[string, string]> = [
  ['#b24d22', '#7a3418'],
  ['#31574c', '#16241f'],
  ['#41516d', '#1c2433'],
  ['#8a6428', '#3a2a12'],
  ['#634573', '#2a1d33'],
  ['#8c4a2f', '#3a1c10'],
];

function configureTexture<T extends THREE.Texture>(texture: T): T {
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  return texture;
}

function makeFallbackTexture(index: number, label?: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 360;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const [from, to] = FALLBACK_PALETTES[index % FALLBACK_PALETTES.length]!;
    const gradient = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    gradient.addColorStop(0, from);
    gradient.addColorStop(1, to);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    /* Branded placeholder artwork: sun-over-horizon mark + gallery title */
    ctx.fillStyle = 'rgba(244, 239, 230, 0.88)';
    ctx.beginPath();
    ctx.arc(canvas.width * 0.5, 122, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(244, 239, 230, 0.88)';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    [150, 168, 186].forEach((y, row) => {
      const half = 78 - row * 18;
      ctx.beginPath();
      ctx.moveTo(canvas.width * 0.5 - half, y);
      ctx.lineTo(canvas.width * 0.5 + half, y);
      ctx.stroke();
    });

    if (label) {
      ctx.fillStyle = '#f4efe6';
      ctx.font = '600 34px Georgia, "Iowan Old Style", "Palatino Linotype", serif';
      ctx.textBaseline = 'alphabetic';
      const words = label.split(/\s+/);
      const lines: string[] = [];
      let line = '';
      for (const word of words) {
        const next = line ? `${line} ${word}` : word;
        if (ctx.measureText(next).width > 552 && line) {
          lines.push(line);
          line = word;
        } else {
          line = next;
        }
        if (lines.length === 2) break;
      }
      if (line && lines.length < 2) lines.push(line);
      lines.slice(0, 2).forEach((text, row) => ctx.fillText(text, 44, 308 + row * 38));
    }
  }
  return configureTexture(new THREE.CanvasTexture(canvas));
}

function loadCoverTexture(url: string, index: number, label?: string): Promise<THREE.Texture> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (texture: THREE.Texture) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(configureTexture(texture));
    };
    /* Covers on R2 or picsum: never let one slow image block the reel */
    const timer = window.setTimeout(() => finish(makeFallbackTexture(index, label)), 7000);
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');
    loader.load(
      url,
      (texture) => finish(texture),
      undefined,
      () => finish(makeFallbackTexture(index, label)),
    );
  });
}

/** Screen-space point-in-convex-quad (clockwise or counter-clockwise). */
function pointInQuad(px: number, py: number, quad: Array<[number, number]>): boolean {
  let sign = 0;
  for (let i = 0; i < quad.length; i++) {
    const [x1, y1] = quad[i]!;
    const [x2, y2] = quad[(i + 1) % quad.length]!;
    const cross = (x2 - x1) * (py - y1) - (y2 - y1) * (px - x1);
    if (Math.abs(cross) < 1e-6) continue;
    const current = cross > 0 ? 1 : -1;
    if (sign === 0) sign = current;
    else if (sign !== current) return false;
  }
  return true;
}

function shortestRel(slots: number, length: number): number {
  const mod = ((slots % length) + length) % length;
  return mod > length / 2 ? mod - length : mod;
}

interface RowState {
  length: number;
  offset: number;
  dir: number;
  y: number;
}

export async function createReelScene(options: ReelSceneOptions): Promise<ReelScene> {
  const { canvas, covers } = options;
  const count = covers.length;
  if (count === 0) throw new Error('No covers to display');

  /* Transparent buffer: the CSS neo-Swiss --home-bg backdrop (which follows
     the theme automatically) shows through behind the cards. */
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  /* Card shadow strength comes from CSS tokens so light mode stays quiet and
     dark mode keeps a soft grounding shadow. */
  const readShadowAlpha = () => {
    const raw = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--card-shadow-alpha'));
    return Number.isFinite(raw) ? raw : 0.16;
  };
  let shadowAlpha = readShadowAlpha();
  const syncShadowAlpha = () => {
    shadowAlpha = readShadowAlpha();
    cards.forEach((card) => {
      const u = card.shadow.material.uniforms as Record<string, THREE.IUniform>;
      (u.uShadowAlpha as THREE.IUniform<number>).value = shadowAlpha;
    });
  };
  const themeObserver = new MutationObserver(syncShadowAlpha);
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  window.addEventListener('dawnpedia:themechange', syncShadowAlpha);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  camera.position.set(0, CAMERA_Y, CAMERA_Z);
  camera.lookAt(0, CAMERA_Y, 0);

  /* ---- Textures with progress reporting ---- */
  let loadedCount = 0;
  const progressStep = () => {
    loadedCount += 1;
    options.onProgress?.(loadedCount / count);
  };
  const texturePromises = covers.map((url, index) =>
    loadCoverTexture(url, index, options.labels?.[index]).then((texture) => {
      progressStep();
      return texture;
    }),
  );

  /* ---- Geometry, materials, meshes ---- */
  const geometry = new THREE.PlaneGeometry(1, 1, 40, 10);
  interface Card {
    mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
    shadow: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
    texture: THREE.Texture;
    row: number;
    slot: number;
  }
  const cards: Card[] = [];

  let viewWidth = window.innerWidth;
  let viewHeight = window.innerHeight;
  let visibleW = 9;
  let cardW = 2.2;
  let cardH = cardW * CARD_ASPECT;
  let spacing = cardW * 1.14;
  let verticalMode = false;
  let rows: RowState[] = [];
  let layoutRows = 0;

  const buildCard = (texture: THREE.Texture): Card => {
    const uniforms = {
      uTexture: { value: texture },
      uCorners: { value: new THREE.Vector4(0, 0, 0, 0) },
      uCurve: { value: CURVE },
      uVertical: { value: 0 },
      uOpacity: { value: 0 },
      uCardAspect: { value: cardW / cardH },
      uScreenAspect: { value: camera.aspect },
      uEdgeFade: { value: 1 },
    };
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      uniforms,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 0;
    mesh.scale.set(cardW, cardH, 1);

    const shadowMaterial = new THREE.ShaderMaterial({
      vertexShader: SHADOW_VERTEX_SHADER,
      fragmentShader: SHADOW_FRAGMENT_SHADER,
      uniforms: {
        uCurve: { value: CURVE },
        uVertical: { value: 0 },
        uOpacity: { value: 0 },
        uShadowAlpha: { value: readShadowAlpha() },
      },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const shadow = new THREE.Mesh(geometry, shadowMaterial);
    shadow.frustumCulled = false;
    shadow.renderOrder = -1;
    shadow.visible = false;
    scene.add(shadow);
    scene.add(mesh);
    return { mesh, shadow, texture, row: 0, slot: 0 };
  };

  const textures = await Promise.all(texturePromises);
  textures.forEach((texture) => {
    cards.push(buildCard(texture));
  });

  /* ---- State ---- */
  let expandedIndex = -1;
  let hovered = -1;
  let disposed = false;
  let routePaused = false;
  let autoPaused = false;
  let rafId = 0;
  let lastTime = performance.now();

  const assignRows = (rowCount: number) => {
    const base = Math.floor(count / rowCount);
    const remainder = count % rowCount;
    const lengths = Array.from({ length: rowCount }, (_, r) => base + (r < remainder ? 1 : 0));
    const previous = rows;
    const sameShape = layoutRows === rowCount && previous.length === rowCount;
    rows = lengths.map((length, r) => {
      const previousRow = sameShape ? previous[r] : undefined;
      /* Rows 0 & 2 drift left→right (offset decreases → cards move right);
         the middle row drifts right→left. On phones the single vertical
         column drifts upward (offset increases → y = -rel·spacing grows). */
      const dir = rowCount === 3 ? (r === 1 ? 1 : -1) : 1;
      const stagger = rowCount === 3 && !previousRow ? r * 1.6 : 0;
      return {
        length,
        offset: previousRow ? previousRow.offset : stagger,
        dir,
        y: 0,
      };
    });
    layoutRows = rowCount;

    let index = 0;
    for (let r = 0; r < rowCount; r++) {
      for (let s = 0; s < lengths[r]!; s++) {
        const card = cards[index]!;
        card.row = r;
        card.slot = s;
        index += 1;
      }
    }
  };

  const computeLayout = () => {
    viewWidth = window.innerWidth;
    viewHeight = window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(viewWidth, viewHeight);

    camera.aspect = viewWidth / viewHeight;
    const visibleH = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * CAMERA_Z;
    visibleW = visibleH * camera.aspect;
    const rowCount = viewWidth <= 720 ? 1 : 3;
    verticalMode = rowCount === 1;

    let cameraY = CAMERA_Y;
    let rowGap = 0;

    if (verticalMode) {
      /* Phones: one single vertical marquee column (cards drift upward). */
      cardW = Math.min(visibleW * 0.82, 2.75);
      cardH = cardW * CARD_ASPECT;
      spacing = cardH * 1.28;
    } else {
      /* Desktop / tablet: three curved rows. Landscape desktops show ~4–5
         cards across; portrait tablets (iPad etc.) use larger cards and spread
         the three rows through the full band between top chrome and HUD so
         those taller viewports do not leave big empty gaps top and bottom. */
      const portraitTablet = viewHeight > viewWidth;
      const topPad = portraitTablet
        ? Math.min(128, Math.max(104, viewHeight * 0.1))
        : Math.min(110, Math.max(86, viewHeight * 0.105));
      const bottomPad = portraitTablet
        ? Math.min(96, Math.max(84, viewHeight * 0.085))
        : Math.min(96, Math.max(74, viewHeight * 0.09));
      const availableWorld = Math.max(2.6, ((viewHeight - topPad - bottomPad) / viewHeight) * visibleH);
      const rowFactor = portraitTablet ? 1.5 : 1.26;
      const maxCardH = availableWorld / (2 * rowFactor + 1);
      const widthFraction = portraitTablet ? 0.42 : 0.27;
      cardW = Math.min(visibleW * widthFraction, maxCardH / CARD_ASPECT);
      cardH = cardW * CARD_ASPECT;
      spacing = cardW * 1.14;
      rowGap = cardH * rowFactor;
      const centerFraction = (topPad + (viewHeight - bottomPad)) / 2 / viewHeight;
      cameraY = (centerFraction - 0.5) * visibleH;
    }

    camera.position.set(0, cameraY, CAMERA_Z);
    camera.lookAt(0, cameraY, 0);
    camera.updateProjectionMatrix();

    assignRows(rowCount);
    rows.forEach((row, r) => {
      row.y = rowCount === 3 ? (1 - r) * rowGap : 0;
    });

    if (expandedIndex === -1 && hovered === -1) {
      cards.forEach((card) => {
        card.mesh.scale.set(cardW, cardH, 1);
      });
    }
    cards.forEach((card) => {
      const uniforms = card.mesh.material.uniforms as Record<string, THREE.IUniform>;
      (uniforms.uCardAspect as THREE.IUniform<number>).value = cardW / cardH;
      (uniforms.uScreenAspect as THREE.IUniform<number>).value = camera.aspect;
      (uniforms.uVertical as THREE.IUniform<number>).value = verticalMode ? 1 : 0;
      (uniforms.uOpacity as THREE.IUniform<number>).value =
        (uniforms.uOpacity as THREE.IUniform<number>).value || 0;
      card.shadow.scale.set(cardW * 1.36, cardH * 1.54, 1);
      const shadowUniforms = card.shadow.material.uniforms as Record<string, THREE.IUniform>;
      (shadowUniforms.uVertical as THREE.IUniform<number>).value = verticalMode ? 1 : 0;
      (shadowUniforms.uShadowAlpha as THREE.IUniform<number>).value = shadowAlpha;
    });
  };

  computeLayout();

  /* ---- Hit testing in screen space (the shader bends cards) ---- */
  const screenQuad = (cardIndex: number): Array<[number, number]> => {
    const card = cards[cardIndex]!;
    const startX = card.mesh.position.x;
    const startY = card.mesh.position.y;
    const localCorners: Array<[number, number]> = [
      [-0.5, -0.5],
      [0.5, -0.5],
      [0.5, 0.5],
      [-0.5, 0.5],
    ];
    const point = new THREE.Vector3();
    return localCorners.map(([lx, ly]) => {
      const worldX = startX + lx * cardW;
      const worldY = startY + ly * cardH;
      const worldZ = (verticalMode ? worldY * worldY : worldX * worldX) * CURVE;
      point.set(worldX, worldY, worldZ).project(camera);
      return [(point.x * 0.5 + 0.5) * viewWidth, (-point.y * 0.5 + 0.5) * viewHeight];
    });
  };

  const cardAtScreen = (clientX: number, clientY: number): number => {
    let best = -1;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let index = 0; index < count; index++) {
      const card = cards[index]!;
      if (!card.mesh.visible) continue;
      const row = rows[card.row];
      if (!row) continue;
      const rel = shortestRel(card.slot - row.offset, row.length);
      const distance = Math.abs(rel);
      if (distance > 2.6 || distance >= bestDistance) continue;
      if (pointInQuad(clientX, clientY, screenQuad(index))) {
        best = index;
        bestDistance = distance;
      }
    }
    return best;
  };

  const edgePoint = new THREE.Vector3();
  const smoothFade = (value: number, start: number, end: number) => {
    const t = Math.min(1, Math.max(0, (value - start) / (end - start)));
    return 1 - t * t * (3 - 2 * t);
  };

  const updateCardTransforms = () => {
    for (let index = 0; index < count; index++) {
      const card = cards[index]!;
      const row = rows[card.row];
      if (!row) continue;
      const rel = shortestRel(card.slot - row.offset, row.length);
      const x = verticalMode ? 0 : rel * spacing;
      const y = verticalMode ? -rel * spacing : row.y;

      /* Fade cards smoothly into the paper near the viewport edges instead of
         cutting them at a visibility threshold. Uses the card's projected
         bounds along the scroll axis (x for rows, y for the phone column). */
      let centerNdc: number;
      let halfNdc: number;
      if (verticalMode) {
        const topY = y + cardH * 0.5;
        const bottomY = y - cardH * 0.5;
        edgePoint.set(0, topY, topY * topY * CURVE).project(camera);
        const topNdc = edgePoint.y;
        edgePoint.set(0, bottomY, bottomY * bottomY * CURVE).project(camera);
        const bottomNdc = edgePoint.y;
        centerNdc = (topNdc + bottomNdc) / 2;
        halfNdc = Math.max(0.03, Math.abs(topNdc - bottomNdc) / 2);
      } else {
        const leftX = x - cardW * 0.5;
        const rightX = x + cardW * 0.5;
        edgePoint.set(leftX, y, leftX * leftX * CURVE).project(camera);
        const leftNdc = edgePoint.x;
        edgePoint.set(rightX, y, rightX * rightX * CURVE).project(camera);
        const rightNdc = edgePoint.x;
        centerNdc = (leftNdc + rightNdc) / 2;
        halfNdc = Math.max(0.03, Math.abs(rightNdc - leftNdc) / 2);
      }
      const fadeStart = Math.max(0.6, 1 - halfNdc * 1.4);
      const fadeEnd = 1 + halfNdc * 0.9;
      const fade = smoothFade(Math.abs(centerNdc), fadeStart, fadeEnd);
      const visible = fade > 0.004;
      card.mesh.visible = visible;
      card.shadow.visible = visible && expandedIndex === -1;
      if (!visible) continue;

      card.mesh.position.set(x, y, 0);
      const uniforms = card.mesh.material.uniforms as Record<string, THREE.IUniform>;
      (uniforms.uEdgeFade as THREE.IUniform<number>).value = fade;

      card.shadow.position.set(x, y - cardH * 0.045, 0);
      const shadowUniforms = card.shadow.material.uniforms as Record<string, THREE.IUniform>;
      const cardOpacity = (uniforms.uOpacity as THREE.IUniform<number>).value;
      (shadowUniforms.uOpacity as THREE.IUniform<number>).value = cardOpacity * fade;
    }
  };
  updateCardTransforms();

  /* ---- Hover lift ---- */
  const setHovered = (index: number) => {
    if (expandedIndex !== -1) return;
    if (hovered === index) return;
    if (hovered !== -1 && cards[hovered]) {
      const prev = cards[hovered]!;
      prev.mesh.renderOrder = 0;
      gsap.to(prev.mesh.scale, { x: cardW, y: cardH, duration: 0.35, ease: 'power2.out', overwrite: true });
    }
    hovered = index;
    if (hovered !== -1 && cards[hovered]) {
      const next = cards[hovered]!;
      next.mesh.renderOrder = 1;
      gsap.to(next.mesh.scale, {
        x: cardW * 1.06,
        y: cardH * 1.06,
        duration: 0.4,
        ease: 'power2.out',
        overwrite: true,
      });
    }
    options.onHover?.(hovered);
    const viewport = canvas.parentElement;
    if (viewport) viewport.classList.toggle('is-pointing', hovered !== -1);
  };

  /* ---- Pointer: hover + click-vs-drag ---- */
  let pointerDownX = 0;
  let pointerDownY = 0;
  let pointerDownTime = 0;
  let pointerDownActive = false;
  let dragged = false;

  const onPointerDown = (event: PointerEvent) => {
    if (expandedIndex !== -1 || disposed) return;
    pointerDownActive = true;
    dragged = false;
    pointerDownX = event.clientX;
    pointerDownY = event.clientY;
    pointerDownTime = performance.now();
  };

  const onPointerMove = (event: PointerEvent) => {
    if (expandedIndex !== -1 || disposed) return;
    if (pointerDownActive && Math.hypot(event.clientX - pointerDownX, event.clientY - pointerDownY) > 6) {
      dragged = true;
    }
    if (event.pointerType === 'mouse' && !pointerDownActive) {
      const hit = cardAtScreen(event.clientX, event.clientY);
      if (hit !== hovered) setHovered(hit);
    }
  };

  const onPointerUp = (event: PointerEvent) => {
    if (!pointerDownActive) return;
    pointerDownActive = false;
    const wasClick = !dragged && performance.now() - pointerDownTime < 600;
    if (wasClick && expandedIndex === -1 && !disposed) {
      const hit = cardAtScreen(event.clientX, event.clientY);
      if (hit !== -1) options.onSelect?.(hit);
    }
  };

  const onPointerLeave = () => {
    if (hovered !== -1) setHovered(-1);
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('pointerleave', onPointerLeave);

  /* ---- Render loop ---- */
  const tick = () => {
    if (disposed) return;
    rafId = window.requestAnimationFrame(tick);
    const now = performance.now();
    const dt = Math.min(64, now - lastTime);
    lastTime = now;

    if (expandedIndex === -1 && !routePaused) {
      if (!autoPaused) {
        const dtSec = dt / 1000;
        const pxPerSec = layoutRows === 1 ? 78 : 92;
        const pixelSpacing = (spacing / visibleW) * viewWidth;
        const slotsPerSec = pxPerSec / Math.max(1, pixelSpacing);
        rows.forEach((row) => {
          row.offset += row.dir * slotsPerSec * dtSec;
          if (Math.abs(row.offset) > row.length * 1000) {
            row.offset = ((row.offset % row.length) + row.length) % row.length;
          }
        });
      }
      updateCardTransforms();
    }

    renderer.render(scene, camera);
  };

  const onVisibility = () => {
    if (document.hidden) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    } else if (!disposed && !routePaused && rafId === 0) {
      lastTime = performance.now();
      tick();
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  const onPageHide = () => {
    window.cancelAnimationFrame(rafId);
    rafId = 0;
  };
  const onPageShow = () => {
    if (!disposed && !routePaused && rafId === 0) {
      lastTime = performance.now();
      tick();
    }
  };
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('pageshow', onPageShow);

  const onResize = () => {
    computeLayout();
    updateCardTransforms();
  };
  window.addEventListener('resize', onResize);

  const onContextLost = (event: Event) => {
    event.preventDefault();
    options.onContextLost?.();
  };
  canvas.addEventListener('webglcontextlost', onContextLost);

  /* ---- Public controls ---- */
  const expand = (index: number) =>
    new Promise<void>((resolve) => {
      if (expandedIndex !== -1) {
        resolve();
        return;
      }
      const selectedIndex = ((index % count) + count) % count;
      expandedIndex = selectedIndex;

      if (hovered !== -1) {
        const prevHover = cards[hovered]!;
        gsap.killTweensOf(prevHover.mesh.scale);
        hovered = -1;
        canvas.parentElement?.classList.remove('is-pointing', 'is-grabbing');
      }

      cards.forEach((card, cardIndex) => {
        const uniforms = card.mesh.material.uniforms as Record<string, THREE.IUniform>;
        const corners = (uniforms.uCorners as THREE.IUniform<THREE.Vector4>).value;
        const curve = uniforms.uCurve as THREE.IUniform<number>;
        const opacity = uniforms.uOpacity as THREE.IUniform<number>;

        gsap.killTweensOf(card.mesh.scale);
        card.mesh.scale.set(cardW, cardH, 1);
        gsap.killTweensOf([corners, curve, opacity]);

        if (cardIndex === selectedIndex) {
          const row = rows[card.row]!;
          const rel = shortestRel(card.slot - row.offset, row.length);
          card.mesh.visible = true;
          card.mesh.renderOrder = 2;
          card.mesh.position.x = verticalMode ? 0 : rel * spacing;
          card.mesh.position.y = verticalMode ? -rel * spacing : row.y;
          scene.remove(card.mesh);
          scene.add(card.mesh);
          corners.set(0, 0, 0, 0);
          curve.value = CURVE;
          opacity.value = 1;

          /* Reference morph: each corner pulls to the viewport with a tiny
             0.05s stagger over 0.8s while the row curvature flattens. */
          const timeline = gsap.timeline({ onComplete: () => resolve() });
          const duration = 0.8;
          const easing = 'power2.inOut';
          timeline
            .to(corners, { x: 1, duration, ease: easing }, 0)
            .to(corners, { y: 1, duration, ease: easing }, 0.05)
            .to(corners, { z: 1, duration, ease: easing }, 0.1)
            .to(corners, { w: 1, duration, ease: easing }, 0.15)
            .to(curve, { value: 0, duration, ease: easing }, 0);
        } else {
          gsap.to(opacity, { value: 0, duration: 0.35, ease: 'power2.out' });
        }
        card.shadow.visible = false;
        if (cardIndex === selectedIndex) (uniforms.uEdgeFade as THREE.IUniform<number>).value = 1;
      });
    });

  const collapse = () =>
    new Promise<void>((resolve) => {
      if (expandedIndex === -1) {
        resolve();
        return;
      }
      const selectedIndex = expandedIndex;
      const selected = cards[selectedIndex]!;
      const uniforms = selected.mesh.material.uniforms as Record<string, THREE.IUniform>;
      const corners = (uniforms.uCorners as THREE.IUniform<THREE.Vector4>).value;
      const curve = uniforms.uCurve as THREE.IUniform<number>;
      gsap.killTweensOf([corners, curve]);

      const timeline = gsap.timeline({
        onComplete: () => {
          expandedIndex = -1;
          cards.forEach((card) => {
            card.mesh.renderOrder = 0;
          });
          computeLayout();
          updateCardTransforms();
          resolve();
        },
      });
      const duration = 0.55;
      const easing = 'power2.inOut';
      timeline
        .to(corners, { x: 0, y: 0, z: 0, w: 0, duration, ease: easing }, 0)
        .to(curve, { value: CURVE, duration, ease: easing }, 0);

      cards.forEach((card, cardIndex) => {
        if (cardIndex === selectedIndex) return;
        const other = card.mesh.material.uniforms as Record<string, THREE.IUniform>;
        gsap.to(other.uOpacity as THREE.IUniform<number>, { value: 1, duration: 0.5, ease: 'power2.out' });
      });
    });

  const ensureVisible = (index: number) => {
    const card = cards[((index % count) + count) % count];
    if (!card) return;
    const row = rows[card.row];
    if (!row) return;
    /* Bring the selected card to the centre of its row while motion is paused. */
    row.offset = card.slot;
    updateCardTransforms();
  };

  const setAutoPaused = (paused: boolean) => {
    autoPaused = paused;
  };

  const pause = () => {
    routePaused = true;
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  const resume = () => {
    routePaused = false;
    if (!disposed && !document.hidden && rafId === 0) {
      lastTime = performance.now();
      tick();
    }
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    window.cancelAnimationFrame(rafId);
    rafId = 0;
    themeObserver.disconnect();
    window.removeEventListener('dawnpedia:themechange', syncShadowAlpha);
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('pageshow', onPageShow);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointerleave', onPointerLeave);
    canvas.removeEventListener('webglcontextlost', onContextLost);
    cards.forEach((card) => {
      card.mesh.material.dispose();
      card.shadow.material.dispose();
      card.texture.dispose();
    });
    geometry.dispose();
    renderer.dispose();
  };

  /* ---- Fade cards in and start ---- */
  cards.forEach((card, index) => {
    const opacity = card.mesh.material.uniforms.uOpacity as THREE.IUniform<number>;
    gsap.to(opacity, { value: 1, duration: 0.9, ease: 'power2.out', delay: (index % 6) * 0.04 });
  });

  lastTime = performance.now();
  tick();

  return {
    expand,
    collapse,
    ensureVisible,
    setAutoPaused,
    pause,
    resume,
    isExpanded: () => expandedIndex !== -1,
    dispose,
  };
}
