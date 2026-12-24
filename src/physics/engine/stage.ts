/** The screen: one renderer shared by all rooms, how sharp it is, and the finishing touches. */
import {
  ACESFilmicToneMapping,
  EquirectangularReflectionMapping,
  HalfFloatType,
  LinearFilter,
  PCFShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  RepeatWrapping,
  Scene,
  ShaderChunk,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  Vector2,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

/** One of the three places you can be in. */
export interface Room {
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  /** Moves everything on by this many real seconds. */
  update(seconds: number): void;
  resize(width: number, height: number): void;
  /** How strong the glow of very bright things is. 0 turns it off. */
  glow?: number;
  dispose(): void;
}

/** 0: phones that struggle, 1: phones, 2: computers. */
export type Tier = 0 | 1 | 2;

// A shiny edge can come out absurdly bright for one pixel, and the glow would turn that into a coloured flash.
if (!ShaderChunk.opaque_fragment.includes('tooBright'))
  ShaderChunk.opaque_fragment = `const float tooBright = 7.0;
  outgoingLight = min(max(outgoingLight, vec3(0.0)), vec3(tooBright));
  if (any(isnan(outgoingLight))) outgoingLight = vec3(0.0);
  ${ShaderChunk.opaque_fragment}`;

const TEX = '/physics/tex/';
const loader = new TextureLoader();

export class Stage {
  readonly renderer: WebGLRenderer;
  readonly host: HTMLElement;
  tier: Tier;
  room: Room | null = null;
  width = 1;
  height = 1;
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private pass: RenderPass | null = null;
  private sharp = 1;
  private slow = 0;
  private frames = 0;
  private settled = 0;
  private readonly pmrem: PMREMGenerator;
  private readonly textures = new Map<string, Texture>();
  private readonly watch: ResizeObserver;

  constructor(host: HTMLElement, tier?: Tier) {
    this.host = host;
    const touch = matchMedia('(pointer: coarse)').matches;
    this.tier = tier ?? (touch ? 1 : 2);
    this.renderer = new WebGLRenderer({ antialias: this.tier < 2, powerPreference: 'high-performance' });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.8;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.domElement.setAttribute('aria-hidden', 'true');
    host.append(this.renderer.domElement);
    this.pmrem = new PMREMGenerator(this.renderer);
    this.watch = new ResizeObserver(() => this.fit());
    this.watch.observe(host);
    this.fit();
  }

  /** The most pixels per CSS pixel this machine gets, turned down by `measure` when it can't keep up. */
  private get ratio() {
    const most = [1, 1.5, 2][this.tier];
    return Math.min(devicePixelRatio || 1, most) * this.sharp;
  }

  private fit() {
    this.width = Math.max(1, this.host.clientWidth);
    this.height = Math.max(1, this.host.clientHeight);
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(this.width, this.height, false);
    this.composer?.setPixelRatio(this.ratio);
    this.composer?.setSize(this.width, this.height);
    this.room?.resize(this.width, this.height);
    // A new size wipes the canvas, so draw at once. Otherwise you'd see one empty frame.
    this.draw();
  }

  enter(room: Room) {
    this.room = room;
    room.resize(this.width, this.height);
    this.frames = this.slow = 0;
    if (this.pass) {
      this.pass.scene = room.scene;
      this.pass.camera = room.camera;
    }
  }

  private finishing(room: Room) {
    if (!this.composer) {
      const size = this.renderer.getDrawingBufferSize(new Vector2());
      const target = new WebGLRenderTarget(size.x, size.y, { type: HalfFloatType, samples: 4 });
      this.composer = new EffectComposer(this.renderer, target);
      this.pass = new RenderPass(room.scene, room.camera);
      this.bloom = new UnrealBloomPass(new Vector2(this.width / 2, this.height / 2), 0.3, 0.6, 1.5);
      this.composer.addPass(this.pass);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
      this.composer.setPixelRatio(this.ratio);
      this.composer.setSize(this.width, this.height);
    }
    this.bloom!.strength = room.glow ?? 0;
    return this.composer;
  }

  draw() {
    const room = this.room;
    if (!room) return;
    if (this.tier === 2) this.finishing(room).render();
    else this.renderer.render(room.scene, room.camera);
  }

  /** Watches how long frames take, and gives up some sharpness before it gets choppy. */
  measure(seconds: number) {
    if (seconds > 0.25) return; // The tab was away.
    this.frames++;
    this.slow += seconds;
    if (this.frames < 50) return;
    const average = this.slow / this.frames;
    this.frames = this.slow = 0;
    if (average > 1 / 42 && this.sharp > 0.5) {
      this.sharp = Math.max(0.5, this.sharp * 0.82);
      this.settled = 0;
      if (this.sharp < 0.7 && this.tier > 0) {
        this.tier = (this.tier - 1) as Tier;
        this.sharp = 0.9;
        this.composer?.dispose();
        this.composer = this.bloom = this.pass = null;
      }
      this.fit();
    } else if (average < 1 / 57 && this.sharp < 1 && ++this.settled > 6) {
      this.sharp = Math.min(1, this.sharp * 1.1);
      this.settled = 0;
      this.fit();
    }
  }

  /** A surface photo. Colour photos are 'color', the rest are numbers. */
  texture(name: string, repeat = 1): Texture {
    const key = `${name}@${repeat}`;
    let t = this.textures.get(key);
    if (!t) {
      t = loader.load(`${TEX}${name}.webp`);
      if (name.endsWith('-color')) t.colorSpace = SRGBColorSpace;
      t.wrapS = t.wrapT = RepeatWrapping;
      t.repeat.setScalar(repeat);
      t.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      this.textures.set(key, t);
    }
    return t;
  }

  /** The photo sky: `light` for reflections and shade, `photo` to look at. */
  async sky() {
    const [hdr, photo] = await Promise.all([
      new HDRLoader().loadAsync(`${TEX}sky.hdr`),
      loader.loadAsync(`${TEX}sky.jpg`),
    ]);
    hdr.mapping = EquirectangularReflectionMapping;
    photo.colorSpace = SRGBColorSpace;
    photo.minFilter = LinearFilter;
    photo.generateMipmaps = false;
    const light = this.pmrem.fromEquirectangular(hdr).texture;
    hdr.dispose();
    return { light, photo };
  }
  /** Light and reflections from a small scene, for the rooms indoors. */
  lightFrom(scene: Scene, blur = 0.02) {
    return this.pmrem.fromScene(scene, blur).texture;
  }

  dispose() {
    this.watch.disconnect();
    this.composer?.dispose();
    for (const t of this.textures.values()) t.dispose();
    this.pmrem.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
