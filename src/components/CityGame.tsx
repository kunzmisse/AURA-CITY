import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { createCharacter } from 'ara3d';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Client, getStateCallbacks } from 'colyseus.js';
import { supabase } from '../lib/supabase';

type Props = { onExit: () => void; accessToken: string; username: string; appearance?: Record<string, unknown> };

export default function CityGame({ onExit, accessToken, username, appearance }: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const [networkStatus, setNetworkStatus] = useState('Connexion au monde...');
  const [mapOpen, setMapOpen] = useState(false);
  const [mapZoom, setMapZoom] = useState(1);
  const [mapLayers, setMapLayers] = useState({ services: true, transport: true, repere: true });
  const [mapDestination, setMapDestination] = useState('Aucun lieu sélectionné');
  const [mapDestinationPoint, setMapDestinationPoint] = useState<{ x: number; z: number; label: string } | null>(null);
  const mapDestinationPointRef = useRef<{ x: number; z: number; label: string } | null>(null);
  useEffect(() => { mapDestinationPointRef.current = mapDestinationPoint; }, [mapDestinationPoint]);

  useEffect(() => {
    const host = mountRef.current;
    if (!host) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x9ba9b2);
    scene.fog = new THREE.Fog(0xc6c0b3, 340, 1900);

    const camera = new THREE.PerspectiveCamera(65, host.clientWidth / host.clientHeight, 0.1, 3000);
    camera.position.set(0, 5, 9);

    const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    // Limite la charge GPU et la chauffe sur les ordinateurs portables et mobiles.
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(host.clientWidth, host.clientHeight);
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.style.background = '#9ba9b2';
    renderer.domElement.style.cursor = 'grab';
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.setClearColor(0x9ba9b2, 1);
    host.appendChild(renderer.domElement);

    // Pipeline de rendu inspiré du moteur de référence : lumière diffuse,
    // bloom discret et sortie colorimétrique après les passes de post-traitement.
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(host.clientWidth, host.clientHeight),
      0.18,
      0.32,
      0.9
    );
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());

    const skyNight = new THREE.Color(0x9ba9b2);
    const skyDay = new THREE.Color(0x9ba9b2);
    const fogNight = new THREE.Color(0xc6c0b3);
    const fogDay = new THREE.Color(0xc6c0b3);
    const hemi = new THREE.HemisphereLight(0xfff1dc, 0x5d594d, 1.4);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffe3bd, 3.1);
    sun.position.set(-25, 48, 20);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 260;
    sun.shadow.camera.left = -150;
    sun.shadow.camera.right = 150;
    sun.shadow.camera.top = 150;
    sun.shadow.camera.bottom = -150;
    sun.shadow.bias = -0.00018;
    scene.add(sun);
    const dayNightSky = new THREE.Color();
    const dayNightFog = new THREE.Color();

    // Dôme atmosphérique procédural : dégradé physique, brume d'horizon et nuages volumétriques.
    const skyMaterial = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: `varying vec3 vSkyDirection; void main(){ vSkyDirection=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `
        varying vec3 vSkyDirection;
        float hash(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
        float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y); }
        float fbm(vec2 p){ float v=0.0,a=0.55; for(int i=0;i<5;i++){v+=noise(p)*a;p*=2.03;a*=0.5;} return v; }
        void main(){
          vec3 d=normalize(vSkyDirection);
          float horizon=clamp(1.0-abs(d.y),0.0,1.0);
          vec3 zenith=vec3(0.20,0.36,0.52);
          vec3 midSky=vec3(0.48,0.61,0.69);
          vec3 horizonSky=vec3(0.78,0.70,0.58);
          vec3 col=mix(zenith,midSky,smoothstep(0.05,0.62,1.0-d.y));
          col=mix(col,horizonSky,pow(horizon,5.0)*0.82);
          vec2 cloudUV=d.xz/(max(0.16,d.y+0.34))*1.65;
          float clouds=fbm(cloudUV*1.35+vec2(0.0,0.17));
          clouds=smoothstep(0.54,0.76,clouds)*smoothstep(-0.08,0.24,d.y);
          float shade=fbm(cloudUV*2.7+4.0);
          vec3 cloudCol=mix(vec3(0.53,0.57,0.59),vec3(0.96,0.91,0.82),shade);
          col=mix(col,cloudCol,clouds*0.78);
          vec3 sunDir=normalize(vec3(-0.62,0.42,-0.66));
          float sunGlow=pow(max(dot(d,sunDir),0.0),48.0);
          float halo=pow(max(dot(d,sunDir),0.0),5.0);
          col+=vec3(1.0,0.72,0.42)*sunGlow*1.2+vec3(0.95,0.62,0.36)*halo*0.12;
          gl_FragColor=vec4(col,1.0);
        }`
    });
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(1800, 48, 32), skyMaterial);
    skyDome.frustumCulled = false;
    skyDome.renderOrder = -1000;
    scene.add(skyDome);

    // Bibliothèque de props 3D réalistes CC0 avec textures intégrées (GLB).
    const realisticPropLoader = new GLTFLoader();
    const realisticPropCache = new Map<string, Promise<THREE.Group>>();
    const addRealisticProp = (url: string, x: number, z: number, scale: number, rotationY = 0) => {
      let pending = realisticPropCache.get(url);
      if (!pending) {
        pending = new Promise<THREE.Group>((resolve, reject) => {
          realisticPropLoader.load(url, gltf => resolve(gltf.scene), undefined, reject);
        });
        realisticPropCache.set(url, pending);
      }
      pending.then(source => {
        const model = source.clone(true);
        model.scale.setScalar(scale);
        model.rotation.y = rotationY;
        model.updateMatrixWorld(true);
        const bounds = new THREE.Box3().setFromObject(model);
        const center = new THREE.Vector3();
        bounds.getCenter(center);
        model.position.set(x - center.x, -bounds.min.y, z - center.z);
        model.traverse(object => {
          if (object instanceof THREE.Mesh) {
            object.castShadow = true;
            object.receiveShadow = true;
          }
        });
        scene.add(model);
      }).catch(error => console.warn('AURA CITY : modèle 3D CC0 indisponible', url, error));
    };
    // Matériaux conservés pour les accessoires intérieurs et éléments de décor secondaires.
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x26374a, metalness: 0.72, roughness: 0.34 });
    const civicDark = new THREE.MeshStandardMaterial({ color: 0x14283b, roughness: 0.7 });
    const treeTrunkMat = new THREE.MeshStandardMaterial({ color: 0x60452f, roughness: 1 });
    const foliageMat = new THREE.MeshStandardMaterial({ color: 0x1d765b, roughness: 1 });
    const benchMat = new THREE.MeshStandardMaterial({ color: 0x34485d, roughness: 0.78 });
    const palmTrunkMat = new THREE.MeshStandardMaterial({ color: 0x806044, roughness: 1 });

    const realisticCityProps = {
      ledStreetLight: 'https://cdn.mint.gg/owned-artifacts/703e16a74558afc89526d022c382d0874b5f8f32187a87169b01bb7d7943376d',
      parkBench: 'https://cdn.mint.gg/owned-artifacts/66e577eec77b4728d9ff2c4541b14851ace4871dcd577c421290a394c1372821',
      busStop: 'https://cdn.mint.gg/owned-artifacts/135ca8f584c8edbf710d5bb8fcd0940e06cf64cc5926019d4fe48b31e63e1e63',
      palmTree: 'https://cdn.mint.gg/owned-artifacts/0a2d550bda23727dbfe230ea8859ae7fe8587d850e653f1fe4bcbc9f9b60f25f',
      gasStation: 'https://cdn.mint.gg/owned-artifacts/b038f6909c7d0a9c761937167ff3cd48758f686fc6b5ae8f3b20be8856f6ca85'
    };

    // Textures photographiques PBR Poly Haven (CC0) : matériaux scannés, pas de motifs dessinés.
    const textureLoader = new THREE.TextureLoader();
    const asphaltDiffuse = textureLoader.load(
      'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/asphalt_02/asphalt_02_diff_1k.jpg',
      undefined,
      undefined,
      error => console.warn('AURA CITY : texture asphalte indisponible', error)
    );
    asphaltDiffuse.wrapS = THREE.RepeatWrapping;
    asphaltDiffuse.wrapT = THREE.RepeatWrapping;
    asphaltDiffuse.colorSpace = THREE.SRGBColorSpace;
    asphaltDiffuse.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
    const groundTexture = asphaltDiffuse.clone();
    groundTexture.repeat.set(56, 56);
    groundTexture.needsUpdate = true;
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(420, 420),
      new THREE.MeshStandardMaterial({ color: 0xffffff, map: groundTexture, roughness: 0.96, metalness: 0 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    // Même matériau photographique scanné pour l'asphalte, avec répétition à l'échelle de la chaussée.
    const makeRoadMaterial = (repeatX: number, repeatY: number) => {
      const texture = asphaltDiffuse.clone();
      texture.repeat.set(repeatX, repeatY);
      texture.needsUpdate = true;
      return new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: texture,
        roughness: 0.96,
        metalness: 0
      });
    };
    const roadMat = makeRoadMaterial(1.5, 18);
    const road = new THREE.Mesh(new THREE.PlaneGeometry(28, 390), makeRoadMaterial(2.2, 34));
    road.rotation.x = -Math.PI / 2;
    road.position.y = 0.015;
    road.receiveShadow = true;
    scene.add(road);
    const crossRoad = new THREE.Mesh(new THREE.PlaneGeometry(390, 24), makeRoadMaterial(34, 2));
    crossRoad.rotation.x = -Math.PI / 2;
    crossRoad.position.y = 0.02;
    crossRoad.receiveShadow = true;
    scene.add(crossRoad);

    // Réseau d'avenues secondaires pour relier les nouveaux quartiers.
    for (const avenueX of [-75, -25, 25, 75]) {
      const avenue = new THREE.Mesh(new THREE.PlaneGeometry(20, 390), makeRoadMaterial(1.8, 34));
      avenue.rotation.x = -Math.PI / 2; avenue.position.set(avenueX, 0.018, 0); avenue.receiveShadow = true; scene.add(avenue);
    }
    for (const avenueZ of [-75, 75, 150]) {
      const avenue = new THREE.Mesh(new THREE.PlaneGeometry(390, 20), makeRoadMaterial(34, 1.8));
      avenue.rotation.x = -Math.PI / 2; avenue.position.set(0, 0.019, avenueZ); avenue.receiveShadow = true; scene.add(avenue);
    }

    // Marquages routiers réalistes sur les quatre grands axes élargis.
    const avenueLineMat = new THREE.MeshBasicMaterial({ color: 0xf2eee0 });
    const avenueCenterMat = new THREE.MeshBasicMaterial({ color: 0xf1c85a });
    for (const avenueX of [-75, -25, 25, 75]) {
      for (let z = -185; z <= 185; z += 14) {
        const centerDash = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.045, 6.5), avenueCenterMat);
        centerDash.position.set(avenueX, 0.075, z);
        scene.add(centerDash);
        for (const laneX of [-5.4, 5.4]) {
          const laneDash = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.04, 5.2), avenueLineMat);
          laneDash.position.set(avenueX + laneX, 0.07, z + 1.5);
          scene.add(laneDash);
        }
      }
    }
    for (const avenueZ of [-75, 75, 150]) {
      for (let x = -185; x <= 185; x += 14) {
        const laneDash = new THREE.Mesh(new THREE.BoxGeometry(6.5, 0.045, 0.2), avenueLineMat);
        laneDash.position.set(x, 0.075, avenueZ);
        scene.add(laneDash);
      }
    }

    // Passages piétons zébrés aux carrefours : peinture mate légèrement surélevée.
    const crosswalkMat = new THREE.MeshStandardMaterial({ color: 0xe7e5dc, roughness: 0.92, metalness: 0 });
    const addCrosswalk = (x: number, z: number, acrossX: boolean) => {
      for (let stripe = -5; stripe <= 5; stripe++) {
        const bar = new THREE.Mesh(
          new THREE.BoxGeometry(acrossX ? 1.15 : 0.72, 0.035, acrossX ? 0.72 : 1.15),
          crosswalkMat
        );
        bar.position.set(x + (acrossX ? stripe * 1.65 : 0), 0.092, z + (acrossX ? 0 : stripe * 1.65));
        bar.receiveShadow = true;
        scene.add(bar);
      }
    };
    // Les bandes sont placées avant chaque carrefour, sans recouvrir son centre.
    for (const avenueX of [-75, -25, 25, 75]) {
      for (const avenueZ of [-75, 75, 150]) {
        for (const offset of [-12, 12]) {
          addCrosswalk(avenueX, avenueZ + offset, true);
          addCrosswalk(avenueX + offset, avenueZ, false);
        }
      }
    }

    // Canal paysager et quatre ponts routiers praticables.
    const canalMat = new THREE.MeshStandardMaterial({ color: 0x426f7d, roughness: 0.2, metalness: 0.08 });
    const canal = new THREE.Mesh(new THREE.PlaneGeometry(390, 18), canalMat);
    canal.rotation.x = -Math.PI / 2; canal.position.set(0, -0.035, 112); scene.add(canal);
    const bridgeDeckMat = new THREE.MeshStandardMaterial({ color: 0x777d7d, roughness: 0.86 });
    const bridgeRailMat = new THREE.MeshStandardMaterial({ color: 0x39464d, metalness: 0.68, roughness: 0.38 });
    for (const bridgeX of [-75, -25, 25, 75]) {
      const deck = new THREE.Mesh(new THREE.BoxGeometry(21, 0.85, 40), bridgeDeckMat);
      deck.position.set(bridgeX, 0.62, 112); deck.receiveShadow = true; deck.castShadow = true; scene.add(deck);
      const asphaltDeck = new THREE.Mesh(new THREE.PlaneGeometry(19, 39), makeRoadMaterial(1.8, 3.6));
      asphaltDeck.rotation.x = -Math.PI / 2; asphaltDeck.position.set(bridgeX, 1.06, 112); scene.add(asphaltDeck);
      // Rampas de raccordement pour relier réellement le tablier aux avenues.
      for (const end of [-1, 1]) {
        const ramp = new THREE.Mesh(new THREE.BoxGeometry(20, 0.72, 10), bridgeDeckMat);
        ramp.position.set(bridgeX, 0.38, 112 + end * 24);
        ramp.rotation.x = end * 0.075;
        ramp.receiveShadow = true; ramp.castShadow = true; scene.add(ramp);
        const rampSurface = new THREE.Mesh(new THREE.PlaneGeometry(19, 9.8), makeRoadMaterial(1.8, 1));
        rampSurface.rotation.x = -Math.PI / 2 + end * 0.075;
        rampSurface.position.set(bridgeX, 0.76, 112 + end * 24);
        scene.add(rampSurface);
      }
      // Ligne axiale jaune continue par segments, bien visible sur chaque pont.
      for (let dz = -17; dz <= 17; dz += 6) {
        const bridgeMark = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.035, 3.2), avenueCenterMat);
        bridgeMark.position.set(bridgeX, 1.095, 112 + dz);
        scene.add(bridgeMark);
      }
      for (const side of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.25, 40), bridgeRailMat);
        rail.position.set(bridgeX + side * 10.1, 1.55, 112); rail.castShadow = true; scene.add(rail);
        for (let z = 94; z <= 130; z += 4) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.6, 0.3), bridgeRailMat);
          post.position.set(bridgeX + side * 10.1, 1.5, z); scene.add(post);
        }
      }
      for (const z of [94.5, 129.5]) {
        const abutment = new THREE.Mesh(new THREE.BoxGeometry(22, 2, 2.5), new THREE.MeshStandardMaterial({ color: 0x85827b, roughness: 0.95 }));
        abutment.position.set(bridgeX, -0.25, z); scene.add(abutment);
      }
    }

    // Trottoirs surélevés qui bordent les deux grands axes.
    const sidewalkTexture = asphaltDiffuse.clone();
    sidewalkTexture.repeat.set(2, 24);
    sidewalkTexture.needsUpdate = true;
    const sidewalkMat = new THREE.MeshStandardMaterial({ color: 0xc3c3c3, map: sidewalkTexture, roughness: 1 });
    const curbMat = new THREE.MeshStandardMaterial({ color: 0x999999, map: sidewalkTexture, roughness: 1 });
    const addSidewalk = (width: number, length: number, x: number, z: number) => {
      const pavement = new THREE.Mesh(new THREE.BoxGeometry(width, 0.22, length), sidewalkMat);
      pavement.position.set(x, 0.11, z);
      pavement.receiveShadow = true;
      scene.add(pavement);
      const curb = new THREE.Mesh(new THREE.BoxGeometry(width, 0.16, length), curbMat);
      curb.position.set(x, 0.19, z);
      scene.add(curb);
    };
    addSidewalk(3.2, 390, -16.2, 0);
    addSidewalk(3.2, 390, 16.2, 0);
    addSidewalk(390, 3.0, 0, -14.0);
    addSidewalk(390, 3.0, 0, 14.0);
    // Trottoirs continus dans les nouveaux quartiers, de part et d'autre des avenues.
    for (const avenueX of [-75, -25, 25, 75]) {
      addSidewalk(2.4, 390, avenueX - 11.2, 0);
      addSidewalk(2.4, 390, avenueX + 11.2, 0);
    }
    for (const avenueZ of [-75, 75, 150]) {
      addSidewalk(390, 2.4, 0, avenueZ - 11.2);
      addSidewalk(390, 2.4, 0, avenueZ + 11.2);
    }

    // Feux tricolores de carrefour : poteaux métalliques et optiques colorées.
    const signalPoleMat = new THREE.MeshStandardMaterial({ color: 0x343b3e, metalness: 0.72, roughness: 0.42 });
    const signalCaseMat = new THREE.MeshStandardMaterial({ color: 0x202629, metalness: 0.38, roughness: 0.55 });
    const signalLensMats = [
      new THREE.MeshStandardMaterial({ color: 0x5c1717, emissive: 0x7d1010, emissiveIntensity: 0.22, roughness: 0.3 }),
      new THREE.MeshStandardMaterial({ color: 0x69501a, emissive: 0x8b6810, emissiveIntensity: 0.18, roughness: 0.3 }),
      new THREE.MeshStandardMaterial({ color: 0x174d2d, emissive: 0x0b5b2b, emissiveIntensity: 0.2, roughness: 0.3 })
    ];
    const addTrafficSignal = (x: number, z: number, faceX: number, faceZ: number) => {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 4.7, 10), signalPoleMat);
      pole.position.set(x, 2.35, z); pole.castShadow = true; scene.add(pole);
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.58, 1.5, 0.48), signalCaseMat);
      housing.position.set(x + faceX * 0.28, 4.05, z + faceZ * 0.28);
      housing.castShadow = true; scene.add(housing);
      for (let i = 0; i < 3; i++) {
        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.16, 16), signalLensMats[i]);
        lens.position.set(x + faceX * 0.535, 4.53 - i * 0.48, z + faceZ * 0.535);
        lens.rotation.y = faceX === 0 ? 0 : faceX > 0 ? Math.PI / 2 : -Math.PI / 2;
        scene.add(lens);
      }
    };
    for (const avenueX of [-75, -25, 25, 75]) {
      for (const avenueZ of [-75, 75, 150]) {
        addTrafficSignal(avenueX - 12.4, avenueZ - 12.4, 1, 1);
        addTrafficSignal(avenueX + 12.4, avenueZ + 12.4, -1, -1);
      }
    }

    // Lampadaires urbains photoréalistes GLB, avec textures PBR embarquées.
    for (let z = -90; z <= 90; z += 30) {
      for (const side of [-1, 1]) {
        addRealisticProp(realisticCityProps.ledStreetLight, side * 11.2, z, 2.55, side < 0 ? Math.PI : 0);
      }
    }
    // Marquages routiers : lignes axiales, séparations de voies et flèches directionnelles.
    const lanePaint = new THREE.MeshBasicMaterial({ color: 0xe7edf5 });
    const centerPaint = new THREE.MeshBasicMaterial({ color: 0xf3c96b });
    for (let z = -96; z <= 96; z += 12) {
      const dash = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.035, 5.2), centerPaint);
      dash.position.set(0, 0.055, z);
      scene.add(dash);
      for (const x of [-4.6, 4.6]) {
        const divider = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.03, 3.8), lanePaint);
        divider.position.set(x, 0.052, z + 1.5);
        scene.add(divider);
      }
    }
    for (let x = -96; x <= 96; x += 12) {
      const dash = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.035, 0.11), lanePaint);
      dash.position.set(x, 0.055, 0);
      scene.add(dash);
    }
    // Flèches peintes au sol avant le carrefour.
    const arrowMat = new THREE.MeshBasicMaterial({ color: 0xdbe7f3, side: THREE.DoubleSide });
    for (const z of [-17, 17]) {
      for (const x of [-5.2, 5.2]) {
        const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.48, 1.45, 3), arrowMat);
        arrow.rotation.x = Math.PI / 2;
        arrow.rotation.z = z < 0 ? Math.PI : 0;
        arrow.position.set(x, 0.085, z);
        scene.add(arrow);
      }
    }

    // Passages piétons au carrefour central.
    const crossingMat = new THREE.MeshBasicMaterial({ color: 0xd7e6f4 });
    for (let i = -5; i <= 5; i++) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.035, 4.2), crossingMat);
      stripe.position.set(i * 1.35, 0.075, -4.7);
      scene.add(stripe);
      const opposite = stripe.clone();
      opposite.position.z = 4.7;
      scene.add(opposite);
    }
    // Bancs publics et palmiers remplacés par des modèles GLB réalistes, textures intégrées.
    for (const z of [-55, -25, 25, 55]) {
      for (const side of [-1, 1]) {
        addRealisticProp(realisticCityProps.parkBench, side * 11.2, z + 2.1, 0.95, side < 0 ? Math.PI / 2 : -Math.PI / 2);
      }
    }
    const palmPositions = [
      [-13.4, -82], [13.4, -82], [-13.4, -42], [13.4, -42],
      [-13.4, 42], [13.4, 42], [-13.4, 82], [13.4, 82],
      [-48, -12], [48, 12], [-78, 12], [78, -12]
    ];
    palmPositions.forEach(([x, z]) => {
      addRealisticProp(realisticCityProps.palmTree, x, z, 3.1, x < 0 ? 0.18 : -0.18);
    });

    // Skyline remplacée plus bas par des modèles architecturaux GLB réels.

    // Abribus complet réaliste (structure, vitrages et banc) chargé depuis un GLB CC0.
    for (const z of [-18, 18]) {
      addRealisticProp(realisticCityProps.busStop, 10.1, z, 1.25, Math.PI);
    }

    // Bornes lumineuses et jardinières pour habiller le terre-plein du carrefour.
    const planterMat = new THREE.MeshStandardMaterial({ color: 0x344c50, roughness: 0.92 });
    const flowerMat = new THREE.MeshStandardMaterial({ color: 0x2d8d69, roughness: 1 });
    for (const z of [-5.8, 5.8]) {
      for (const x of [-7.4, 7.4]) {
        const planter = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.48, 0.8), planterMat);
        planter.position.set(x, 0.24, z);
        scene.add(planter);
        const shrub = new THREE.Mesh(new THREE.SphereGeometry(0.46, 8, 6), flowerMat);
        shrub.position.set(x, 0.72, z);
        scene.add(shrub);
      }
    }

    const lineMat = new THREE.MeshBasicMaterial({ color: 0xd5c8a9 });
    for (let z = -95; z <= 95; z += 12) {
      const dash = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.025, 5), lineMat);
      dash.position.set(0, 0.06, z);
      scene.add(dash);
    }

    // Panneaux de quartier : repères visuels légers le long de l'avenue principale.
    const districtLabels = [
      { z: -72, title: 'NORTH DISTRICT', subtitle: 'QUARTIER NORD', color: '#087bff' },
      { z: 0, title: 'AURA DOWNTOWN', subtitle: 'CENTRE-VILLE', color: '#00c8ff' },
      { z: 72, title: 'SOUTH DISTRICT', subtitle: 'QUARTIER SUD', color: '#13a887' }
    ];
    districtLabels.forEach(({ z, title, subtitle, color }) => {
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 192;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#071426';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.strokeStyle = color;
        ctx.lineWidth = 8;
        ctx.strokeRect(5, 5, 502, 182);
        ctx.fillStyle = color;
        ctx.font = 'bold 42px Arial';
        ctx.fillText(title, 24, 82);
        ctx.fillStyle = '#d9efff';
        ctx.font = '24px Arial';
        ctx.fillText(subtitle, 26, 132);
        ctx.fillStyle = '#8daac8';
        ctx.font = '16px Arial';
        ctx.fillText('AURA RP  •  NEBULA STUDIO', 26, 164);
      }
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      const boardMaterial = new THREE.MeshBasicMaterial({ map: texture });
      const board = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 1.32), boardMaterial);
      board.position.set(13.1, 3.2, z);
      board.rotation.y = -Math.PI / 2;
      scene.add(board);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 3.1, 7), poleMat);
      post.position.set(13.1, 1.55, z);
      scene.add(post);
    });

    // Station-service remplacée par un vrai modèle GLB réaliste avec textures PBR intégrées.
    addRealisticProp(realisticCityProps.gasStation, 27, -28, 8);

    const buildingColliders: Array<{ minX: number; maxX: number; minZ: number; maxZ: number }> = [];
    // Façades architecturales PBR générées en haute résolution : béton, pierre,
    // joints, vitrages réfléchissants et variations par étage (pas de fenêtres en cubes).
    const facadePalettes = [
      { wall: '#b8b2a7', shadow: '#77766f', glass: '#182b3a', trim: '#d8d1c5' },
      { wall: '#a99b87', shadow: '#71695e', glass: '#203746', trim: '#d0c3ad' },
      { wall: '#c4c0b7', shadow: '#85847e', glass: '#253b49', trim: '#e4dfd5' },
      { wall: '#956f5c', shadow: '#604a40', glass: '#1b303a', trim: '#c1a28e' },
      { wall: '#8e9187', shadow: '#62675f', glass: '#1d3039', trim: '#c1c3b9' },
      { wall: '#a99e91', shadow: '#70675e', glass: '#1c3342', trim: '#d1c6b8' },
      { wall: '#c8bba6', shadow: '#827766', glass: '#1d3443', trim: '#e2d5c1' }
    ];
    const buildingMats = facadePalettes.map((palette, styleIndex) => {
      const canvas = document.createElement('canvas');
      canvas.width = 1024;
      canvas.height = 1024;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = palette.wall;
        ctx.fillRect(0, 0, 1024, 1024);
        // Grain subtil du béton / enduit.
        for (let i = 0; i < 14500; i++) {
          const shade = Math.random() > 0.5 ? 255 : 0;
          ctx.fillStyle = `rgba(${shade},${shade},${shade},${Math.random() * 0.055})`;
          const size = 1 + Math.random() * 3;
          ctx.fillRect(Math.random() * 1024, Math.random() * 1024, size, size);
        }
        const floors = 8;
        const cols = 5 + (styleIndex % 3);
        const floorH = 1024 / floors;
        const marginX = 44;
        const gapX = 24;
        const winW = (1024 - marginX * 2 - gapX * (cols - 1)) / cols;
        for (let floor = 0; floor < floors; floor++) {
          const y = floor * floorH;
          ctx.fillStyle = palette.shadow;
          ctx.fillRect(0, y + floorH - 13, 1024, 13);
          ctx.fillStyle = palette.trim;
          ctx.fillRect(0, y + floorH - 17, 1024, 4);
          for (let col = 0; col < cols; col++) {
            const x = marginX + col * (winW + gapX);
            const wy = y + 34;
            const wh = floorH - 68;
            ctx.fillStyle = 'rgba(20,25,29,0.65)';
            ctx.fillRect(x - 7, wy - 7, winW + 14, wh + 14);
            const glass = ctx.createLinearGradient(x, wy, x + winW, wy + wh);
            glass.addColorStop(0, '#101e29');
            glass.addColorStop(0.42, palette.glass);
            glass.addColorStop(1, '#526b76');
            ctx.fillStyle = glass;
            ctx.fillRect(x, wy, winW, wh);
            // Reflet du ciel dans chaque vitrage.
            ctx.fillStyle = 'rgba(190,218,229,0.16)';
            ctx.beginPath();
            ctx.moveTo(x + winW * 0.12, wy);
            ctx.lineTo(x + winW * 0.42, wy);
            ctx.lineTo(x + winW * 0.18, wy + wh);
            ctx.lineTo(x, wy + wh);
            ctx.fill();
            ctx.fillStyle = 'rgba(220,226,220,0.35)';
            ctx.fillRect(x + winW * 0.48, wy, Math.max(3, winW * 0.035), wh);
            ctx.fillStyle = palette.trim;
            ctx.fillRect(x - 5, wy - 5, winW + 10, 5);
            ctx.fillRect(x - 5, wy + wh, winW + 10, 6);
            ctx.fillRect(x - 4, wy, 4, wh);
            ctx.fillRect(x + winW, wy, 4, wh);
            // Stores intérieurs partiellement visibles.
            if ((floor * 7 + col * 3 + styleIndex) % 4 === 0) {
              ctx.fillStyle = 'rgba(190,178,151,0.34)';
              ctx.fillRect(x + 5, wy + wh * 0.62, winW - 10, wh * 0.22);
            }
          }
        }
        // Joints verticaux et bandeaux de corniche.
        ctx.fillStyle = palette.trim;
        for (let col = 0; col <= cols; col++) {
          const x = marginX - gapX / 2 + col * (winW + gapX);
          ctx.fillRect(x, 0, 7, 1024);
        }
        ctx.fillStyle = 'rgba(30,34,36,0.22)';
        ctx.fillRect(0, 0, 1024, 18);
        ctx.fillRect(0, 1004, 1024, 20);
      }
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
      return new THREE.MeshStandardMaterial({
        color: 0xffffff, map: texture, roughness: 0.82, metalness: 0.08
      });
    });
    const facadeTrimMat = new THREE.MeshStandardMaterial({ color: 0xe8dfce, roughness: 0.92 });
    const brickMat = new THREE.MeshStandardMaterial({ color: 0xa65f43, roughness: 1 });
    const balconyGlassMat = new THREE.MeshStandardMaterial({ color: 0xa6b7b2, roughness: 0.28, metalness: 0.12, transparent: true, opacity: 0.58 });
    const acUnitMat = new THREE.MeshStandardMaterial({ color: 0x68747a, roughness: 0.75, metalness: 0.25 });
    const windowMat = new THREE.MeshStandardMaterial({
      color: 0x858f8b, emissive: 0x211d16, emissiveIntensity: 0.09,
      metalness: 0.08, roughness: 0.48
    });
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x353a38, metalness: 0.28, roughness: 0.62 });
    const shopPalette = [0xa6533b, 0x718052, 0xc18a45, 0x76645b, 0x9b6b53, 0x8a8270];
    const shopAwningMats = shopPalette.map(color => new THREE.MeshStandardMaterial({ color, roughness: 0.62 }));
    const shopSignMats = shopPalette.map(color => new THREE.MeshStandardMaterial({
      color, emissive: color, emissiveIntensity: 0.28
    }));
    const shopGlass = new THREE.MeshStandardMaterial({
      color: 0x9aa49d, emissive: 0x171a16, emissiveIntensity: 0.04,
      metalness: 0.06, roughness: 0.38, transparent: true, opacity: 0.82
    });
    const shopDoorMat = new THREE.MeshStandardMaterial({ color: 0x172b3d, metalness: 0.5, roughness: 0.35 });
    // Bibliothèque de bâtiments GLB réutilisés pour habiller les îlots de la ville.
    const cityArchitectureLoader = new GLTFLoader();
    // Modèles architecturaux réalistes GLB, textures PBR intégrées, licence CC0.
    const architectureUrls = [
      'https://cdn.mint.gg/owned-artifacts/45dece1a5ddba598c2d931ff6c5715c9efe5457bd4642381aed5af4e02e15aed', // immeuble urbain réaliste
      'https://cdn.mint.gg/owned-artifacts/35536cb38fec89f572411ad234812675a5af7ce3b8b6b0b5d7a3993dc7bb48bd', // immeuble résidentiel en brique
      'https://cdn.mint.gg/owned-artifacts/b294bbcdb08936495831532c20e5e8ac2c2df669aba54d8dca862fe9159e0090', // tour de bureaux en verre
      'https://cdn.mint.gg/owned-artifacts/6023ae2d514a445951aad8bdb6e796e9c606302a8f38ab305e0a274d6867666a' // immeuble résidentiel moderne
    ];
    const architectureCache = new Map<string, Promise<THREE.Group>>();
    const getArchitecture = (url: string) => {
      let pending = architectureCache.get(url);
      if (!pending) {
        pending = new Promise<THREE.Group>((resolve, reject) => {
          cityArchitectureLoader.load(url, gltf => resolve(gltf.scene), undefined, reject);
        });
        architectureCache.set(url, pending);
      }
      return pending;
    };
    function loadCityBuilding(url: string, x: number, z: number, width: number, height: number, depth: number, rotationY = 0) {
      getArchitecture(url).then(source => {
        const model = source.clone(true);
        model.rotation.y = rotationY;
        model.updateMatrixWorld(true);
        const sourceBounds = new THREE.Box3().setFromObject(model);
        const sourceSize = new THREE.Vector3();
        sourceBounds.getSize(sourceSize);
        if (sourceSize.x <= 0 || sourceSize.y <= 0 || sourceSize.z <= 0) return;
        // Garder les proportions natives des GLB : l'ancien ajustement au petit
        // rectangle largeur/profondeur écrasait les immeubles et les rendait minuscules.
        const uniformScale = Math.max(8, Math.min(height, 34)) / sourceSize.y;
        model.scale.setScalar(uniformScale);
        model.updateMatrixWorld(true);
        const scaledBounds = new THREE.Box3().setFromObject(model);
        const scaledSize = new THREE.Vector3();
        scaledBounds.getSize(scaledSize);
        const footprintScale = Math.min(width / Math.max(scaledSize.x, 0.01), depth / Math.max(scaledSize.z, 0.01), 1.2);
        model.scale.multiplyScalar(Math.max(1, footprintScale));
        model.updateMatrixWorld(true);
        const boundsBeforePosition = new THREE.Box3().setFromObject(model);
        model.position.set(
          x - (boundsBeforePosition.min.x + boundsBeforePosition.max.x) / 2,
          -boundsBeforePosition.min.y,
          z - (boundsBeforePosition.min.z + boundsBeforePosition.max.z) / 2
        );
        model.traverse(object => {
          if (object instanceof THREE.Mesh) {
            object.castShadow = true;
            object.receiveShadow = true;
          }
        });
        const bounds = new THREE.Box3().setFromObject(model);
        buildingColliders.push({
          minX: bounds.min.x - 0.2, maxX: bounds.max.x + 0.2,
          minZ: bounds.min.z - 0.2, maxZ: bounds.max.z + 0.2
        });
        scene.add(model);
      }).catch(error => console.warn('AURA CITY : modèle architectural indisponible', url, error));
    }

    // Mairie : bâtiment municipal français réaliste en pierre, avec clocher et toiture ardoise.
    loadCityBuilding('https://cdn.mint.gg/owned-artifacts/ea181258a875e15d06a0f78d634c76ad1a37a23938096c94fa1a76762c7a7dee', -29, 32, 14, 14, 10, 0);

    // Relief montagneux accessible : le même profil sert au maillage et au sol du personnage.
    const mountainGroundHeight = (x: number, z: number) => {
      const main = 47 * Math.exp(-Math.pow((z - 235) / 83, 2)) * Math.exp(-Math.pow(x / 86, 2));
      const westPeak = 17 * Math.exp(-Math.pow((z - 205) / 48, 2)) * Math.exp(-Math.pow((x + 62) / 31, 2));
      const eastPeak = 20 * Math.exp(-Math.pow((z - 250) / 55, 2)) * Math.exp(-Math.pow((x - 61) / 30, 2));
      const valley = -5.5 * Math.exp(-Math.pow((x - 8) / 19, 2)) * Math.exp(-Math.pow((z - 178) / 42, 2));
      const naturalBase = Math.max(0, main + westPeak + eastPeak + valley);
      const plateauMetric = Math.max(Math.abs(x) / 38, Math.abs(z - 235) / 34);
      const plateau = 1 - THREE.MathUtils.smoothstep(plateauMetric, 0.78, 1.42);
      const broadNoise = Math.sin(x * 0.071 + z * 0.029) * 2.1 + Math.cos(x * 0.047 - z * 0.063) * 1.65;
      const ridgeNoise = Math.sin(x * 0.17 + z * 0.095) * 1.05 + Math.cos(x * 0.13 - z * 0.15) * 0.82;
      const fineNoise = Math.sin(x * 0.39 + z * 0.27) * 0.28 + Math.cos(x * 0.31 - z * 0.34) * 0.22;
      const roughness = (broadNoise + ridgeNoise + fineNoise) * Math.min(1, naturalBase / 13) * (1 - plateau);
      return Math.max(0, THREE.MathUtils.lerp(naturalBase + roughness, 48, plateau));
    };
    const mountainGeometry = new THREE.PlaneGeometry(180, 280, 160, 240);
    const mountainPositions = mountainGeometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < mountainPositions.count; i++) {
      const px = mountainPositions.getX(i);
      const pz = mountainPositions.getY(i);
      mountainPositions.setZ(i, mountainGroundHeight(px, 225 - pz));
    }
    mountainGeometry.computeVertexNormals();
    // DoubleSide évite que la face arrière du relief disparaisse quand la caméra
    // se retrouve momentanément dans la pente pendant l'ascension.
    const mountainMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: 0.96, metalness: 0, side: THREE.DoubleSide
    });
    const mountainTextureLoader = new THREE.TextureLoader();
    const applyMountainTexture = (url: string, slot: 'map' | 'normalMap', colorTexture = false) => {
      mountainTextureLoader.load(url, texture => {
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        texture.repeat.set(7, 11);
        texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
        if (colorTexture) texture.colorSpace = THREE.SRGBColorSpace;
        mountainMat[slot] = texture;
        mountainMat.needsUpdate = true;
      }, undefined, error => console.warn('AURA CITY : texture montagne indisponible', url, error));
    };
    applyMountainTexture('https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/rocky_terrain/rocky_terrain_diff_1k.jpg', 'map', true);
    applyMountainTexture('https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/rocky_terrain/rocky_terrain_nor_gl_1k.jpg', 'normalMap');
    const mountains = new THREE.Mesh(mountainGeometry, mountainMat);
    mountains.rotation.x = -Math.PI / 2;
    mountains.position.set(0, 0, 225);
    mountains.receiveShadow = true;
    scene.add(mountains);

    // Sentier pédestre en lacets, posé sur le relief et relié aux rues de la ville.
    const trailPoints: THREE.Vector3[] = [];
    for (let i = 0; i <= 48; i++) {
      const t = i / 48;
      const z = 112 + t * 123;
      const x = 63 - 17 * Math.sin(t * Math.PI * 1.55);
      trailPoints.push(new THREE.Vector3(x, mountainGroundHeight(x, z) + 0.28, z));
    }
    const trailCurve = new THREE.CatmullRomCurve3(trailPoints);
    const trailVertices: number[] = [];
    const trailUvs: number[] = [];
    const trailIndices: number[] = [];
    const trailSegments = 220;
    for (let i = 0; i <= trailSegments; i++) {
      const t = i / trailSegments;
      const point = trailCurve.getPointAt(t);
      const tangent = trailCurve.getTangentAt(t).normalize();
      const side = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();
      const leftX = point.x + side.x * 2.4;
      const leftZ = point.z + side.z * 2.4;
      const rightX = point.x - side.x * 2.4;
      const rightZ = point.z - side.z * 2.4;
      trailVertices.push(leftX, mountainGroundHeight(leftX, leftZ) + 0.22, leftZ);
      trailVertices.push(rightX, mountainGroundHeight(rightX, rightZ) + 0.22, rightZ);
      trailUvs.push(0, t * 18, 1, t * 18);
      if (i < trailSegments) {
        const a = i * 2;
        trailIndices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const trailGeometry = new THREE.BufferGeometry();
    trailGeometry.setAttribute('position', new THREE.Float32BufferAttribute(trailVertices, 3));
    trailGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(trailUvs, 2));
    trailGeometry.setIndex(trailIndices);
    trailGeometry.computeVertexNormals();
    const mountainTrail = new THREE.Mesh(trailGeometry, new THREE.MeshStandardMaterial({ color: 0x9a8b72, roughness: 1, side: THREE.DoubleSide }));
    mountainTrail.receiveShadow = true; scene.add(mountainTrail);
    const trailEdgeMat = new THREE.MeshStandardMaterial({ color: 0x5c5548, roughness: 1 });
    for (let i = 5; i < trailPoints.length; i += 8) {
      const p = trailPoints[i];
      const marker = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 1.1, 7), trailEdgeMat);
      marker.position.set(p.x + 3.1, p.y + 0.45, p.z); scene.add(marker);
    }

    // Grande roue de bord de mer, structure métallique et nacelles.
    const wheelFrameMat = new THREE.MeshStandardMaterial({ color: 0x58666b, metalness: 0.72, roughness: 0.32 });
    const wheelCenter = new THREE.Vector3(-88, 18, -76);
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(15, 0.42, 10, 64), wheelFrameMat);
    wheel.position.copy(wheelCenter);
    scene.add(wheel);
    for (const side of [-1, 1]) {
      const support = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.58, 23, 12), wheelFrameMat);
      support.position.set(-88 + side * 5.2, 10.5, -76);
      support.rotation.z = side * -0.25;
      scene.add(support);
    }
    const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 2.4, 20), wheelFrameMat);
    axle.rotation.x = Math.PI / 2;
    axle.position.copy(wheelCenter);
    scene.add(axle);
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * Math.PI * 2;
      const spoke = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 15, 7), wheelFrameMat);
      spoke.position.set(-88 + Math.cos(a) * 7.5, 18 + Math.sin(a) * 7.5, -76);
      spoke.rotation.z = Math.PI / 2 - a;
      scene.add(spoke);
      const gondola = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.8, 1.5), new THREE.MeshStandardMaterial({ color: i % 2 ? 0xd7b66f : 0x789aa2, roughness: 0.5 }));
      gondola.position.set(-88 + Math.cos(a) * 15, 18 + Math.sin(a) * 15 - 1.7, -76);
      scene.add(gondola);
    }

    // Échangeur autoroutier à plusieurs niveaux, inspiré des grands échangeurs côtiers.
    const freewayMat = new THREE.MeshStandardMaterial({ color: 0x555b5d, roughness: 0.94 });
    const freewayEdgeMat = new THREE.MeshStandardMaterial({ color: 0xb5b7b2, metalness: 0.42, roughness: 0.5 });
    const freewayDeck = (curve: THREE.Curve<THREE.Vector3>, _radius: number, _tube: number) => {
      const segments = 100;
      const positions: number[] = [];
      const indices: number[] = [];
      for (let i = 0; i <= segments; i++) {
        const t = i / segments;
        const point = curve.getPoint(t);
        const tangent = curve.getTangent(t);
        const side = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();
        for (const offset of [-6.2, 6.2]) {
          positions.push(point.x + side.x * offset, point.y, point.z + side.z * offset);
        }
        if (i < segments) {
          const a = i * 2;
          indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      }
      const deckGeometry = new THREE.BufferGeometry();
      deckGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      deckGeometry.setIndex(indices);
      deckGeometry.computeVertexNormals();
      const mesh = new THREE.Mesh(deckGeometry, new THREE.MeshStandardMaterial({ color: 0x555b5d, roughness: 0.94, side: THREE.DoubleSide }));
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      scene.add(mesh);
      for (const offset of [-6.2, 6.2]) {
        const railPoints: THREE.Vector3[] = [];
        for (let i = 0; i <= segments; i++) {
          const t = i / segments;
          const point = curve.getPoint(t);
          const tangent = curve.getTangent(t);
          const side = new THREE.Vector3(-tangent.z, 0, tangent.x).normalize();
          railPoints.push(new THREE.Vector3(point.x + side.x * offset, point.y + 1.05, point.z + side.z * offset));
        }
        const rail = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(railPoints), segments, 0.14, 6, false), freewayEdgeMat);
        scene.add(rail);
      }
    };
    const rampA = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-172, 7, -142), new THREE.Vector3(-125, 8, -118),
      new THREE.Vector3(-82, 9, -112), new THREE.Vector3(-48, 10, -132),
      new THREE.Vector3(-36, 10, -166)
    ]);
    const rampB = new THREE.CatmullRomCurve3([
      new THREE.Vector3(172, 5, -143), new THREE.Vector3(125, 6, -118),
      new THREE.Vector3(82, 7, -112), new THREE.Vector3(48, 8, -132),
      new THREE.Vector3(36, 8, -166)
    ]);
    freewayDeck(rampA, 4.2, 0.45);
    freewayDeck(rampB, 4.2, 0.45);
    const crossRamp = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-148, 4, -105), new THREE.Vector3(-90, 5, -82),
      new THREE.Vector3(0, 6, -78), new THREE.Vector3(90, 5, -82),
      new THREE.Vector3(148, 4, -105)
    ]);
    freewayDeck(crossRamp, 4.6, 0.45);
    for (const [x, z, y] of [[-125,-118,8],[-82,-112,9],[-48,-132,10],[-90,-82,5],[0,-78,6],[90,-82,5],[125,-118,6]] as [number,number,number][]) {
      const column = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.1, y, 12), new THREE.MeshStandardMaterial({ color: 0x85847e, roughness: 0.96 }));
      column.position.set(x, y / 2, z);
      scene.add(column);
    }

    // Tours du centre d'affaires chargées depuis les modèles architecturaux GLB texturés.
    // Centre d'affaires plus compact : quelques tours espacées plutôt qu'un mur continu.
    for (const [i, x, z] of [[0, -104, -132], [1, -52, -132], [2, 52, -132], [3, 104, -132], [4, -78, -98], [5, 78, -98]] as Array<[number, number, number]>) {
      const modelUrl = architectureUrls[i % architectureUrls.length];
      loadCityBuilding(modelUrl, x, z, 15 + (i % 3) * 2, 30 + (i % 4) * 9, 14, (i % 4) * Math.PI / 2);
    }

    // Ambiance de fin d'après-midi : lumière chaude, ciel clair et reflets marins.
    scene.fog = new THREE.Fog(0xc6c0b3, 340, 1900);
    hemi.color.set(0xffe6c8);
    sun.color.set(0xffd5a1);
    sun.position.set(-95, 70, -120);
    sun.intensity = 3.0;

    // Skyline lointaine : tours et immeubles issus des mêmes vrais modèles GLB.
    // Une silhouette urbaine discontinue laisse respirer les vues sur le paysage.
    for (let i = 0; i < 10; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const x = side * (112 + (i % 2) * 8);
      const z = -82 + Math.floor(i / 2) * 34;
      const modelIndex = i % architectureUrls.length;
      loadCityBuilding(architectureUrls[modelIndex], x, z, 11 + (i % 3) * 2, 18 + ((i * 7) % 12), 10 + (i % 2) * 2, (i % 4) * Math.PI / 2);
    }

    for (let x = -5; x <= 5; x++) {
      for (let z = -5; z <= 5; z++) {
        // Îlots résidentiels espacés : axes dégagés et percées visuelles vers la montagne.
        if (Math.abs(x) % 2 !== 0 || Math.abs(z) % 2 !== 0 || Math.abs(x) === 2) continue;
        if (Math.abs(x) < 2 && Math.abs(z) < 2) continue;
        // Îlots réservés aux bâtiments 3D réalistes chargés depuis leurs GLB texturés.
        const realBuildingLots = ['2,2', '-3,3', '2,-3', '-3,-2', '3,-2'];
        if (realBuildingLots.includes(`${x},${z}`)) continue;
        const side = x < 0 ? -1 : 1;
        // Des lots dimensionnés pour les proportions réelles des modèles GLB :
        // les anciens lots de 4 à 9 unités forçaient une réduction excessive des bâtiments.
        const width = 10 + Math.random() * 3;
        const depth = 10 + Math.random() * 3;
        const height = 14 + Math.random() * 22;
        const bx = x * 15 + side * 4;
        const bz = z * 15;
        const styleSeed = Math.abs(x * 13 + z * 7);
        const buildingStyle = styleSeed % 4;
        loadCityBuilding(
          architectureUrls[styleSeed % architectureUrls.length],
          bx, bz, width, height, depth, (styleSeed % 4) * Math.PI / 2
        );
        continue;

        // Ancienne façade procédurale conservée en dessous comme référence.
        const columns = Math.max(2, Math.floor(width / 1.35));
        const rows = Math.max(2, Math.floor((height - 2) / 2.15));
        const windowWidth = Math.min(0.78, (width - 1) / columns * 0.62);
        for (let row = 0; row < rows; row++) {
          const wy = 1.55 + row * 2.05;
          if (wy > height - 1.1) continue;
          for (let col = 0; col < columns; col++) {
            const wx = bx - width / 2 + (col + 0.5) * width / columns;
            const pane = new THREE.Mesh(new THREE.BoxGeometry(windowWidth, 0.92, 0.07), windowMat);
            pane.position.set(wx, wy, bz + depth / 2 + 0.055);
            scene.add(pane);
            const sill = new THREE.Mesh(new THREE.BoxGeometry(windowWidth + 0.12, 0.09, 0.12), frameMat);
            sill.position.set(wx, wy - 0.51, bz + depth / 2 + 0.07);
            scene.add(sill);
          }
        }
        // Fenêtres latérales pour donner du volume aux rues vues en mouvement.
        for (let row = 0; row < rows; row++) {
          const wy = 1.55 + row * 2.05;
          if (wy > height - 1.1) continue;
          for (let col = 0; col < Math.max(1, Math.floor(depth / 2)); col++) {
            const wz = bz - depth / 2 + (col + 0.5) * depth / Math.max(1, Math.floor(depth / 2));
            const pane = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.92, 0.72), windowMat);
            pane.position.set(bx + width / 2 + 0.055, wy, wz);
            scene.add(pane);
          }
        }
        // Encadrements verticaux et bandeaux d'étage : façades moins uniformes.
        for (const edge of [-1, 1]) {
          const pilaster = new THREE.Mesh(new THREE.BoxGeometry(0.16, height, 0.18), facadeTrimMat);
          pilaster.position.set(bx + edge * (width / 2 - 0.12), height / 2, bz + depth / 2 + 0.1);
          scene.add(pilaster);
        }
        for (let floor = 1; floor < Math.floor(height / 3.2); floor++) {
          const band = new THREE.Mesh(new THREE.BoxGeometry(width + 0.18, 0.12, 0.16), facadeTrimMat);
          band.position.set(bx, floor * 3.15, bz + depth / 2 + 0.1);
          scene.add(band);
        }
        const cornice = new THREE.Mesh(new THREE.BoxGeometry(width + 0.55, 0.38, depth + 0.55), facadeTrimMat);
        cornice.position.set(bx, height + 0.16, bz);
        scene.add(cornice);
        const rooftop = new THREE.Mesh(new THREE.BoxGeometry(width * 0.38, 0.65, depth * 0.34), buildingMats[(styleSeed + 2) % buildingMats.length]);
        rooftop.position.set(bx - width * 0.18, height + 0.55, bz);
        scene.add(rooftop);
        // Quelques bâtiments reçoivent un toit en pente, d'autres une terrasse technique.
        if (buildingStyle === 1 && height < 13) {
          const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(width, depth) * 0.72, 2.8, 4), brickMat);
          roof.rotation.y = Math.PI / 4;
          roof.position.set(bx, height + 1.35, bz);
          scene.add(roof);
        } else {
          const vent = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.75, 0.9), acUnitMat);
          vent.position.set(bx + width * 0.24, height + 0.65, bz - depth * 0.18);
          scene.add(vent);
        }
        // Rez-de-chaussée commercial : vitrines, porte, auvent et enseigne propres à chaque façade.
        const shopIndex = Math.abs(x * 7 + z * 3) % shopPalette.length;
        const shopAwningMat = shopAwningMats[shopIndex];
        const shopSignMat = shopSignMats[shopIndex];
        const storefront = new THREE.Mesh(
          new THREE.BoxGeometry(Math.min(width * 0.7, 2.8), 1.25, 0.09), shopGlass
        );
        storefront.position.set(bx - width * 0.12, 1.05, bz + depth / 2 + 0.075);
        scene.add(storefront);
        const shopDoor = new THREE.Mesh(
          new THREE.BoxGeometry(0.62, 1.8, 0.1),
          shopDoorMat
        );
        shopDoor.position.set(bx + width * 0.32, 0.92, bz + depth / 2 + 0.08);
        scene.add(shopDoor);
        const awning = new THREE.Mesh(
          new THREE.BoxGeometry(Math.min(width * 0.82, 3.7), 0.16, 0.72),
          shopAwningMat
        );
        awning.position.set(bx, 2.02, bz + depth / 2 + 0.38);
        scene.add(awning);
        const sign = new THREE.Mesh(
          new THREE.BoxGeometry(Math.min(width * 0.78, 3.5), 0.48, 0.14),
          shopSignMat
        );
        sign.position.set(bx, 2.42, bz + depth / 2 + 0.09);
        scene.add(sign);
        const signFrame = new THREE.Mesh(
          new THREE.BoxGeometry(Math.min(width * 0.78, 3.65), 0.58, 0.08), frameMat
        );
        signFrame.position.set(bx, 2.42, bz + depth / 2 + 0.035);
        scene.add(signFrame);
        sign.position.z = bz + depth / 2 + 0.105;
        // Quelques balcons donnent une silhouette résidentielle aux immeubles hauts.
        if (height > 15 && Math.abs(z) > 15) {
          for (let floor = 1; floor < Math.floor(height / 5); floor++) {
            const balcony = new THREE.Mesh(
              new THREE.BoxGeometry(width * 0.72, 0.16, 0.9),
              facadeTrimMat
            );
            balcony.position.set(bx, floor * 4.8 + 1.1, bz + depth / 2 + 0.42);
            scene.add(balcony);
            const rail = new THREE.Mesh(
              new THREE.BoxGeometry(width * 0.72, 0.5, 0.08),
              buildingStyle === 2 ? balconyGlassMat : poleMat
            );
            rail.position.set(bx, floor * 4.8 + 1.42, bz + depth / 2 + 0.82);
            scene.add(rail);
            for (const supportX of [-0.32, 0.32]) {
              const support = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, 0.08), frameMat);
              support.position.set(bx + width * supportX, floor * 4.8 + 1.38, bz + depth / 2 + 0.82);
              scene.add(support);
            }
          }
        }
      }
    }


    // Squares paysagers pour casser les blocs minéraux et donner des respirations aux quartiers.
    const plazaGrassMat = new THREE.MeshStandardMaterial({ color: 0x527a50, roughness: 1 });
    const plazaPathMat = new THREE.MeshStandardMaterial({ color: 0xb7ad98, roughness: 1 });
    const parkTrunkMat = new THREE.MeshStandardMaterial({ color: 0x72513a, roughness: 1 });
    const parkLeafMats = [
      new THREE.MeshStandardMaterial({ color: 0x47734c, roughness: 1 }),
      new THREE.MeshStandardMaterial({ color: 0x66834d, roughness: 1 }),
      new THREE.MeshStandardMaterial({ color: 0x3f6650, roughness: 1 })
    ];
    const addCityPark = (cx: number, cz: number, size = 22) => {
      const lawn = new THREE.Mesh(new THREE.PlaneGeometry(size, size), plazaGrassMat);
      lawn.rotation.x = -Math.PI / 2;
      lawn.position.set(cx, 0.035, cz);
      lawn.receiveShadow = true;
      scene.add(lawn);
      const path = new THREE.Mesh(new THREE.PlaneGeometry(size * 0.13, size * 0.92), plazaPathMat);
      path.rotation.x = -Math.PI / 2;
      path.position.set(cx, 0.055, cz);
      scene.add(path);
      for (const [dx, dz, scale] of [[-0.34,-0.3,1], [0.34,-0.3,0.9], [-0.34,0.3,0.86], [0.34,0.3,1.08]] as Array<[number,number,number]>) {
        const x = cx + dx * size, z = cz + dz * size;
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22 * scale, 0.34 * scale, 2.5 * scale, 7), parkTrunkMat);
        trunk.position.set(x, 1.25 * scale, z);
        trunk.castShadow = true;
        scene.add(trunk);
        const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.65 * scale, 1), parkLeafMats[Math.floor((Math.abs(dx) + Math.abs(dz)) * 10) % parkLeafMats.length]);
        crown.position.set(x, 3.1 * scale, z);
        crown.castShadow = true;
        scene.add(crown);
      }
    };
    addCityPark(-128, -18, 22);
    addCityPark(128, -18, 22);
    addCityPark(0, 88, 24);


    // Éclairage public et mobilier urbain sur les grands axes.
    const lampPoleMat = new THREE.MeshStandardMaterial({ color: 0x303b43, metalness: 0.72, roughness: 0.35 });
    const lampGlowMat = new THREE.MeshStandardMaterial({ color: 0xffe6a3, emissive: 0xffc45b, emissiveIntensity: 1.35 });
    for (const roadX of [-71.5, -41.5, 41.5, 71.5]) {
      for (let z = -82; z <= 82; z += 41) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 5.2, 7), lampPoleMat);
        pole.position.set(roadX + 3.7, 2.6, z); pole.castShadow = true; scene.add(pole);
        const arm = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.09, 0.09), lampPoleMat);
        arm.position.set(roadX + 4.15, 5.05, z); scene.add(arm);
        const bulb = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.16, 0.32), lampGlowMat);
        bulb.position.set(roadX + 4.65, 4.95, z); scene.add(bulb);
      }
    }
    // Traversées piétonnes peintes aux intersections principales.
    const avenueCrossingMat = new THREE.MeshBasicMaterial({ color: 0xe7e5d9 });
    for (const roadX of [-71.5, -41.5, 41.5, 71.5]) {
      for (const roadZ of [-52.5, -7.5, 37.5]) {
        for (let stripe = 0; stripe < 7; stripe++) {
          const mark = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.035, 3.6), avenueCrossingMat);
          mark.position.set(roadX - 2.2 + stripe * 0.72, 0.065, roadZ - 4.2);
          scene.add(mark);
        }
      }
    }
    // Rangées d'arbres et bancs pour casser l'aspect minéral des rues.
    const avenueTreeTrunk = new THREE.MeshStandardMaterial({ color: 0x72503a, roughness: 1 });
    const avenueTreeLeaves = new THREE.MeshStandardMaterial({ color: 0x39734b, roughness: 1 });
    for (const roadX of [-71.5, -41.5, 41.5, 71.5]) {
      for (let z = -90; z <= 90; z += 30) {
        for (const side of [-1, 1]) {
          const tx = roadX + side * 4.1;
          const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 2.8, 7), avenueTreeTrunk);
          trunk.position.set(tx, 1.4, z); trunk.castShadow = true; scene.add(trunk);
          const crown = new THREE.Mesh(new THREE.SphereGeometry(1.35, 9, 7), avenueTreeLeaves);
          crown.position.set(tx, 3.25, z); crown.castShadow = true; scene.add(crown);
        }
      }
    }

    // Bâtiments urbains réalistes : GLB PBR texturés, licence CC0.
    // Les dimensions sont recalculées depuis chaque modèle pour le poser au sol
    // et créer une collision adaptée, au lieu de cubes de remplacement.
    const loadCityLandmark = (url: string, x: number, z: number, scale: number, rotationY = 0, groundHeight = 0) => {
      getArchitecture(url).then(source => {
        const landmark = source.clone(true);
        landmark.scale.setScalar(scale);
        landmark.rotation.y = rotationY;
        landmark.updateMatrixWorld(true);
        const initialBounds = new THREE.Box3().setFromObject(landmark);
        landmark.position.set(x, groundHeight - initialBounds.min.y, z);
        landmark.updateMatrixWorld(true);
        const bounds = new THREE.Box3().setFromObject(landmark);
        landmark.traverse(object => {
          if (object instanceof THREE.Mesh) {
            object.castShadow = true;
            object.receiveShadow = true;
            object.frustumCulled = true;
          }
        });
        buildingColliders.push({
          minX: bounds.min.x - 0.25, maxX: bounds.max.x + 0.25,
          minZ: bounds.min.z - 0.25, maxZ: bounds.max.z + 0.25
        });
        scene.add(landmark);
      }).catch(error => console.warn('AURA CITY : modèle architectural indisponible', url, error));
    };
    // Quartier résidentiel : tour d'appartements et maison déjà intégrée.
    loadCityLandmark(
      'https://cdn.mint.gg/owned-artifacts/7fb990653cda8d88b941cb30e03141b28e8fd1c90cceb10ab01399bfac90972a',
      34, 30, 12
    );
    loadCityLandmark(
      'https://cdn.mint.gg/owned-artifacts/b9e2049efd24e067cfa7aaedee54a0114889d118a834a927ffc0eca300619b9b',
      -49, 45, 6
    );
    // Centre d'affaires : gratte-ciel Art déco avec textures intégrées.
    loadCityLandmark(
      'https://cdn.mint.gg/owned-artifacts/dfd0c5d6dc684b42bf181111962e4f791d7caebd12ac6ec6843167a7b465c888',
      34, -45, 25
    );
    // Pôle de services : hôpital et concessionnaire automobile.
    loadCityLandmark(
      'https://cdn.mint.gg/owned-artifacts/7145cfefcea5448e0b982084d66776ac8f4704b14d091b013fff5e789a679ba0',
      -49, -30, 21
    );
    // Grand commissariat : bâtiment de bureaux réutilisé comme architecture civique, avec parvis.
    loadCityLandmark(architectureUrls[0], 58, 42, 18, Math.PI / 2);
    const policeForecourt = new THREE.Mesh(new THREE.PlaneGeometry(28, 22), new THREE.MeshStandardMaterial({ color: 0x8c9290, roughness: 0.95 }));
    policeForecourt.rotation.x = -Math.PI / 2; policeForecourt.position.set(58, 0.025, 55); scene.add(policeForecourt);
    loadCityLandmark(
      'https://cdn.mint.gg/owned-artifacts/006010616a753da774713f7eb674444193e9a8c7caa1f1e561b938ae40f63917',
      49, -30, 15
    );

    // Base militaire fictive au sommet : bâtiments de caserne, hangar et tour de contrôle.
    const basePadMat = new THREE.MeshStandardMaterial({ color: 0x777d75, roughness: 0.95 });
    const basePad = new THREE.Mesh(new THREE.BoxGeometry(72, 1.1, 62), basePadMat);
    basePad.position.set(0, 48, 235); basePad.receiveShadow = true; scene.add(basePad);
    loadCityLandmark(architectureUrls[1], -20, 247, 15, 0, 48);
    loadCityLandmark(architectureUrls[2], 0, 247, 17, 0, 48);
    loadCityLandmark(architectureUrls[0], 21, 247, 14, 0, 48);
    const baseHangarMat = new THREE.MeshStandardMaterial({ color: 0x68716d, metalness: 0.35, roughness: 0.72 });
    const hangar = new THREE.Mesh(new THREE.BoxGeometry(20, 9, 15), baseHangarMat);
    hangar.position.set(0, 53, 202); hangar.castShadow = true; hangar.receiveShadow = true; scene.add(hangar);
    const hangarRoof = new THREE.Mesh(new THREE.BoxGeometry(21, 0.65, 16), bridgeRailMat);
    hangarRoof.position.set(0, 57.7, 202); scene.add(hangarRoof);
    const baseAccessRoad = new THREE.Mesh(new THREE.PlaneGeometry(9, 58), makeRoadMaterial(1, 5));
    baseAccessRoad.rotation.x = -Math.PI / 2; baseAccessRoad.position.set(0, 0.03, 140); scene.add(baseAccessRoad);


    // Nouveau quartier de vie : maison témoin meublée et boutique AURA STYLE.
    const homeCenter = new THREE.Vector3(86, 0, 88);
    const shopCenter = new THREE.Vector3(62, 0, 88);
    const roomWall = new THREE.MeshStandardMaterial({ color: 0xd8d1c5, roughness: 0.9 });
    const roomWood = new THREE.MeshStandardMaterial({ color: 0x805a3d, roughness: 0.85 });
    const roomFloor = new THREE.MeshStandardMaterial({ color: 0xb9a98e, roughness: 0.98 });
    const roomAccent = new THREE.MeshStandardMaterial({ color: 0x405a68, roughness: 0.78 });
    const roomGlass = new THREE.MeshStandardMaterial({ color: 0x8db8c6, transparent: true, opacity: 0.5, roughness: 0.2 });
    const roomRoof = new THREE.MeshStandardMaterial({ color: 0x33424b, transparent: true, opacity: 0.18, side: THREE.DoubleSide });
    const roomBox = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; scene.add(m); return m;
    };
    // Maison ouverte sur le dessus pour laisser voir son aménagement en caméra troisième personne.
    roomBox(12, .22, 12, roomFloor, 86, .11, 88);
    roomBox(12, 3, .25, roomWall, 86, 1.5, 82);
    roomBox(.25, 3, 12, roomWall, 80, 1.5, 88);
    roomBox(.25, 3, 12, roomWall, 92, 1.5, 88);
    roomBox(4, 3, .25, roomWall, 82, 1.5, 94);
    roomBox(4, 3, .25, roomWall, 90, 1.5, 94);
    roomBox(12, .16, 12, roomRoof, 86, 3.2, 88);
    roomBox(2.4, 1.7, .1, roomGlass, 83, 1.9, 82.2);
    roomBox(2.4, 1.7, .1, roomGlass, 89, 1.9, 82.2);
    // Lit double, matelas, couette et oreillers.
    roomBox(2.6, .35, 3.3, roomWood, 82.8, .34, 85.3);
    roomBox(2.45, .28, 3.15, new THREE.MeshStandardMaterial({color:0xe9e4dc}), 82.8, .62, 85.3);
    roomBox(2.4, .14, 1.35, new THREE.MeshStandardMaterial({color:0x56728e}), 82.8, .82, 86.1);
    roomBox(.85, .15, .55, new THREE.MeshStandardMaterial({color:0xf4eee4}), 82.15, .85, 84.1);
    roomBox(.85, .15, .55, new THREE.MeshStandardMaterial({color:0xf4eee4}), 83.45, .85, 84.1);
    // Penderie à portes et poignées.
    roomBox(2, 2.5, .82, roomWood, 90.3, 1.25, 84.25);
    roomBox(.92, 2.25, .06, new THREE.MeshStandardMaterial({color:0xb78d68}), 89.8, 1.3, 83.8);
    roomBox(.92, 2.25, .06, new THREE.MeshStandardMaterial({color:0xb78d68}), 90.85, 1.3, 83.8);
    roomBox(.06, .18, .1, civicDark, 90.15, 1.3, 83.72);
    roomBox(.06, .18, .1, civicDark, 90.55, 1.3, 83.72);
    // Salon meublé.
    roomBox(2.9, .65, 1, new THREE.MeshStandardMaterial({color:0x536d78}), 86.5, .48, 91.2);
    roomBox(2.9, 1, .28, new THREE.MeshStandardMaterial({color:0x536d78}), 86.5, .85, 91.62);
    roomBox(2, .16, 1.15, roomWood, 86.5, .48, 89.3);
    roomBox(3.4, .035, 2.3, new THREE.MeshStandardMaterial({color:0x8e7862}), 86.5, .025, 90.4);
    const roomLamp = new THREE.PointLight(0xffd49a, 1.25, 9); roomLamp.position.set(85.3, 2.65, 89); scene.add(roomLamp);
    // Boutique avec comptoir, vitrines et portants colorés.
    roomBox(12, .22, 12, roomFloor, 62, .11, 88);
    roomBox(12, 3, .25, roomWall, 62, 1.5, 82);
    roomBox(.25, 3, 12, roomWall, 56, 1.5, 88);
    roomBox(.25, 3, 12, roomWall, 68, 1.5, 88);
    roomBox(4, 3, .25, roomWall, 58, 1.5, 94);
    roomBox(4, 3, .25, roomWall, 66, 1.5, 94);
    roomBox(12, .16, 12, roomRoof, 62, 3.2, 88);
    roomBox(2.1, 1.8, .1, roomGlass, 59, 1.8, 82.2);
    roomBox(2.1, 1.8, .1, roomGlass, 65, 1.8, 82.2);
    roomBox(4.8, 1, .95, roomWood, 62, .55, 83.6);
    roomBox(5.2, .12, 1.05, roomAccent, 62, 1.1, 83.6);
    for (let rack = 0; rack < 3; rack++) {
      const rx = 58.8 + rack * 3.1;
      roomBox(2.25, .12, .12, roomAccent, rx, 2, 88);
      roomBox(.12, 1.9, .12, roomAccent, rx - 1, 1.05, 88);
      roomBox(.12, 1.9, .12, roomAccent, rx + 1, 1.05, 88);
      const colors = [0x4e7892, 0xa85e4e, 0xc3a36a, 0x526d59];
      for (let h = 0; h < 4; h++) roomBox(.34, .86, .12, new THREE.MeshStandardMaterial({color:colors[(h+rack)%colors.length]}), rx - .72 + h*.48, 1.42, 88);
    }
    const shopBanner = document.createElement('canvas'); shopBanner.width = 512; shopBanner.height = 128;
    const shopBannerCtx = shopBanner.getContext('2d');
    if (shopBannerCtx) { shopBannerCtx.fillStyle='#10283b'; shopBannerCtx.fillRect(0,0,512,128); shopBannerCtx.strokeStyle='#7bd5ff'; shopBannerCtx.lineWidth=7; shopBannerCtx.strokeRect(5,5,502,118); shopBannerCtx.fillStyle='#fff'; shopBannerCtx.font='bold 52px Arial'; shopBannerCtx.textAlign='center'; shopBannerCtx.fillText('AURA STYLE',256,82); }
    const shopBannerTexture = new THREE.CanvasTexture(shopBanner); shopBannerTexture.colorSpace = THREE.SRGBColorSpace;
    const shopBannerMesh = new THREE.Mesh(new THREE.PlaneGeometry(5.2,1.3),new THREE.MeshBasicMaterial({map:shopBannerTexture}));
    shopBannerMesh.position.set(62,3,94.15); scene.add(shopBannerMesh);
    // Appartement témoin dans l'immeuble résidentiel : chambre, penderie et coin salon.
    const apartmentCenter = new THREE.Vector3(38, 0, 48);
    roomBox(10, .22, 10, roomFloor, 38, .11, 48);
    roomBox(10, 3, .24, roomWall, 38, 1.5, 43);
    roomBox(.24, 3, 10, roomWall, 33, 1.5, 48);
    roomBox(.24, 3, 10, roomWall, 43, 1.5, 48);
    roomBox(3.2, 3, .24, roomWall, 34.6, 1.5, 53);
    roomBox(3.2, 3, .24, roomWall, 41.4, 1.5, 53);
    roomBox(10, .16, 10, roomRoof, 38, 3.2, 48);
    roomBox(2.4, 1.7, .1, roomGlass, 36.3, 1.9, 43.2);
    roomBox(2.4, 1.7, .1, roomGlass, 39.7, 1.9, 43.2);
    roomBox(2.45, .34, 3.0, roomWood, 35.4, .34, 46.0);
    roomBox(2.3, .28, 2.85, new THREE.MeshStandardMaterial({color:0xe9e4dc}), 35.4, .62, 46.0);
    roomBox(2.2, .14, 1.15, new THREE.MeshStandardMaterial({color:0x647f9a}), 35.4, .82, 46.8);
    roomBox(1.9, 2.4, .8, roomWood, 41.3, 1.2, 45.0);
    roomBox(.85, 2.2, .06, new THREE.MeshStandardMaterial({color:0xb78d68}), 40.8, 1.25, 44.6);
    roomBox(.85, 2.2, .06, new THREE.MeshStandardMaterial({color:0xb78d68}), 41.8, 1.25, 44.6);
    roomBox(2.7, .62, .95, new THREE.MeshStandardMaterial({color:0x536d78}), 38.8, .48, 51.1);
    roomBox(2.7, .95, .25, new THREE.MeshStandardMaterial({color:0x536d78}), 38.8, .82, 51.55);
    roomBox(1.8, .15, 1.0, roomWood, 38.8, .46, 49.2);

    // Réseau de rues secondaires : relie les îlots d'immeubles au lieu d'un seul carrefour.
    const neighborhoodRoadMat = makeRoadMaterial(1, 18);
    neighborhoodRoadMat.color.set(0xd5d9dc);
    const neighborhoodSidewalkMat = new THREE.MeshStandardMaterial({ color: 0x9a9b91, roughness: 1 });
    const neighborhoodLineMat = new THREE.MeshBasicMaterial({ color: 0xd8d6c9 });
    const verticalStreetXs = [-71.5, -56.5, -41.5, -26.5, 26.5, 41.5, 56.5, 71.5];
    const horizontalStreetZs = [-67.5, -52.5, -37.5, -22.5, -7.5, 7.5, 22.5, 37.5, 52.5, 67.5];
    verticalStreetXs.forEach(x => {
      const street = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 205), neighborhoodRoadMat);
      street.rotation.x = -Math.PI / 2; street.position.set(x, 0.025, 0); scene.add(street);
      for (const side of [-1, 1]) {
        const walk = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, 205), neighborhoodSidewalkMat);
        walk.position.set(x + side * 3.05, 0.07, 0); scene.add(walk);
      }
      for (let z = -96; z <= 96; z += 14) {
        const dash = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.025, 2.8), neighborhoodLineMat);
        dash.position.set(x, 0.055, z); scene.add(dash);
      }
    });
    horizontalStreetZs.forEach(z => {
      const street = new THREE.Mesh(new THREE.PlaneGeometry(205, 5.2), makeRoadMaterial(18, 1));
      street.rotation.x = -Math.PI / 2; street.position.set(0, 0.028, z); street.receiveShadow = true; scene.add(street);
      for (const side of [-1, 1]) {
        const walk = new THREE.Mesh(new THREE.BoxGeometry(205, 0.12, 0.9), neighborhoodSidewalkMat);
        walk.position.set(0, 0.07, z + side * 3.05); scene.add(walk);
      }
    });

    // Front de mer à l'ouest : plage, mer, promenade et petit ponton.
    const seaMat = new THREE.MeshStandardMaterial({ color: 0x087d9a, roughness: 0.28, metalness: 0.08 });
    const sandMat = new THREE.MeshStandardMaterial({ color: 0xd5c49a, roughness: 1 });
    const promenadeMat = new THREE.MeshStandardMaterial({ color: 0x8b765d, roughness: 0.9 });
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(150, 230), seaMat);
    sea.rotation.x = -Math.PI / 2; sea.position.set(-170, -0.12, 0); scene.add(sea);
    const beach = new THREE.Mesh(new THREE.PlaneGeometry(15, 215), sandMat);
    beach.rotation.x = -Math.PI / 2; beach.position.set(-94, 0.005, 0); scene.add(beach);
    const promenade = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.18, 210), promenadeMat);
    promenade.position.set(-86.2, 0.12, 0); scene.add(promenade);
    const pier = new THREE.Mesh(new THREE.BoxGeometry(15, 0.38, 3.8), promenadeMat);
    pier.position.set(-101, 0.24, 18); scene.add(pier);
    for (let x = -107; x <= -95; x += 4) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 2.1, 7), civicDark);
      post.position.set(x, -0.55, 18); scene.add(post);
    }
    const beachTreeMat = new THREE.MeshStandardMaterial({ color: 0x287a53, roughness: 1 });
    for (const z of [-82, -58, -34, 42, 66, 90]) {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 3.6, 8), palmTrunkMat);
      trunk.position.set(-88.5, 1.8, z); scene.add(trunk);
      const crown = new THREE.Mesh(new THREE.SphereGeometry(1.15, 9, 7), beachTreeMat);
      crown.position.set(-88.5, 3.8, z); scene.add(crown);
    }

    // Grand parc paysager à l'est : pelouse, allées, arbres, bancs et bassin décoratif.
    const parkGrassMat = new THREE.MeshStandardMaterial({ color: 0x39734b, roughness: 1 });
    const parkPathMat = new THREE.MeshStandardMaterial({ color: 0xc4b99e, roughness: 1 });
    const parkWaterMat = new THREE.MeshStandardMaterial({ color: 0x278da0, roughness: 0.24, metalness: 0.08 });
    const park = new THREE.Mesh(new THREE.PlaneGeometry(78, 168), parkGrassMat);
    park.rotation.x = -Math.PI / 2; park.position.set(128, 0.018, 0); scene.add(park);
    // Grand parc paysager visitable : promenades croisées, roseraie, lac et belvédère.
    const parkMainPath = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.1, 158), parkPathMat);
    parkMainPath.position.set(128, 0.08, 0); scene.add(parkMainPath);
    const parkCrossPath = new THREE.Mesh(new THREE.BoxGeometry(70, 0.1, 3.8), parkPathMat);
    parkCrossPath.position.set(128, 0.08, 24); scene.add(parkCrossPath);
    const parkLoop = new THREE.Mesh(new THREE.RingGeometry(22, 24, 64), parkPathMat);
    parkLoop.rotation.x = -Math.PI / 2; parkLoop.position.set(128, 0.09, -34); scene.add(parkLoop);
    const pond = new THREE.Mesh(new THREE.CircleGeometry(15, 48), parkWaterMat);
    pond.rotation.x = -Math.PI / 2; pond.position.set(128, 0.075, -34); scene.add(pond);
    const island = new THREE.Mesh(new THREE.CircleGeometry(3.2, 24), parkGrassMat);
    island.rotation.x = -Math.PI / 2; island.position.set(128, 0.09, -34); scene.add(island);
    const gardenBedMat = new THREE.MeshStandardMaterial({ color: 0x6f7651, roughness: 1 });
    for (let i = 0; i < 12; i++) {
      const angle = i * Math.PI / 6;
      const bed = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.3, 0.35, 18), gardenBedMat);
      bed.position.set(128 + Math.cos(angle) * 29, 0.18, -34 + Math.sin(angle) * 29); scene.add(bed);
    }
    // Plusieurs dizaines de vrais modèles 3D texturés, plutôt que des arbres/bancs dessinés.
    for (let z = -72; z <= 72; z += 12) {
      for (const x of [96, 108, 148, 160]) {
        addRealisticProp(realisticCityProps.palmTree, x, z, 2.8, (x + z) % 2 ? 0.12 : -0.12);
      }
    }
    for (let z = -66; z <= 66; z += 22) {
      addRealisticProp(realisticCityProps.parkBench, 128, z, 1.05, Math.PI / 2);
      addRealisticProp(realisticCityProps.parkBench, 116, z + 5, 1.05, -Math.PI / 2);
    }
    const overlook = new THREE.Mesh(new THREE.CylinderGeometry(8, 8, 0.35, 40), promenadeMat);
    overlook.position.set(128, 0.18, -59); scene.add(overlook);
    addRealisticProp(realisticCityProps.ledStreetLight, 128, 78, 2.8);
    addRealisticProp(realisticCityProps.ledStreetLight, 124, 78, 2.8);

    const player = new THREE.Group();
    // Avatar humain stylisé : proportions plus naturelles, vêtements séparés et détails du visage.
    const skinColor = typeof appearance?.skinTone === 'string' ? appearance.skinTone : '#c88962';
    const skinMaterial = new THREE.MeshStandardMaterial({ color: skinColor, roughness: 0.78 });
    const topMaterial = new THREE.MeshStandardMaterial({ color: typeof appearance?.outfitColor === 'string' ? appearance.outfitColor : '#263b58', roughness: 0.72 });
    const outfitStyle = typeof appearance?.outfitStyle === 'string' ? appearance.outfitStyle : 'streetwear';
    const pantsMaterial = new THREE.MeshStandardMaterial({ color: typeof appearance?.pantsColor === 'string' ? appearance.pantsColor : '#202a3a', roughness: 0.88 });
    const shoeMaterial = new THREE.MeshStandardMaterial({ color: typeof appearance?.shoeColor === 'string' ? appearance.shoeColor : '#f1f1ed', roughness: 0.82 });
    const hairMaterial = new THREE.MeshStandardMaterial({ color: typeof appearance?.hairColor === 'string' ? appearance.hairColor : '#29202a', roughness: 0.92 });
    skinMaterial.name = 'aura-skin';
    topMaterial.name = 'aura-top';
    pantsMaterial.name = 'aura-pants';
    shoeMaterial.name = 'aura-shoes';
    hairMaterial.name = 'aura-hair';
    const detailMaterial = new THREE.MeshStandardMaterial({ color: '#20232b', roughness: 0.6 });
    const addPart = (geometry: THREE.BufferGeometry, material: THREE.Material, position: [number, number, number], scale?: [number, number, number]) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(...position);
      if (scale) mesh.scale.set(...scale);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      player.add(mesh);
      return mesh;
    };

    // Jambes articulées autour des hanches pour une marche et une course animées.
    const animatedLegs: THREE.Group[] = [];
    for (const side of [-1, 1]) {
      const leg = new THREE.Group();
      leg.position.set(0, 0.78, 0);
      player.add(leg);
      const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.48, 5, 9), pantsMaterial);
      thigh.position.set(side * 0.145, -0.35, 0);
      thigh.castShadow = true;
      leg.add(thigh);
      const knee = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), pantsMaterial);
      knee.position.set(side * 0.145, -0.06, 0);
      leg.add(knee);
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.075, 0.43), shoeMaterial);
      shoe.position.set(side * 0.145, -0.675, 0.075);
      shoe.castShadow = true;
      leg.add(shoe);
      const sole = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.055, 0.39), detailMaterial);
      sole.position.set(side * 0.145, -0.715, 0.065);
      leg.add(sole);
      animatedLegs.push(leg);
    }
    addPart(new THREE.BoxGeometry(0.43, 0.22, 0.25), pantsMaterial, [0, 0.78, 0]);

    // Sweat / veste avec torse, épaules, manches et poignets.
    addPart(new THREE.CapsuleGeometry(0.265, 0.48, 6, 12), topMaterial, [0, 1.22, 0]);
    addPart(new THREE.SphereGeometry(0.285, 14, 12), topMaterial, [0, 1.48, 0]);
    // Silhouette distinctive pour chaque tenue choisie dans le créateur.
    if (outfitStyle === 'casual') {
      addPart(new THREE.SphereGeometry(0.19, 14, 10), topMaterial, [0, 1.52, -0.19], [1, 0.82, 0.72]); // capuche
      addPart(new THREE.BoxGeometry(0.055, 0.2, 0.025), detailMaterial, [0, 1.22, 0.255]); // cordon du sweat
    } else if (outfitStyle === 'elegant') {
      addPart(new THREE.BoxGeometry(0.105, 0.42, 0.035), detailMaterial, [0, 1.27, 0.255]); // ouverture de veste
      addPart(new THREE.BoxGeometry(0.09, 0.12, 0.035), shoeMaterial, [0, 1.49, 0.255]); // col clair
      for (const side of [-1, 1]) addPart(new THREE.BoxGeometry(0.035, 0.035, 0.025), detailMaterial, [side * 0.075, 1.31, 0.27]);
    } else {
      addPart(new THREE.BoxGeometry(0.34, 0.09, 0.035), detailMaterial, [0, 1.08, 0.255]); // poche streetwear
      addPart(new THREE.BoxGeometry(0.045, 0.23, 0.03), detailMaterial, [0, 1.27, 0.258]); // zip
    }
    // Bras articulés aux épaules, avec manches et mains dans le même groupe.
    const animatedArms: THREE.Group[] = [];
    for (const side of [-1, 1]) {
      const arm = new THREE.Group();
      arm.position.set(side * 0.275, 1.48, 0);
      player.add(arm);
      const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.105, 12, 10), topMaterial);
      shoulder.position.set(0, 0, 0);
      arm.add(shoulder);
      const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.43, 5, 9), topMaterial);
      sleeve.position.set(side * 0.095, -0.26, 0);
      sleeve.rotation.z = side * -0.16;
      sleeve.castShadow = true;
      arm.add(sleeve);
      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 10), skinMaterial);
      hand.position.set(side * 0.13, -0.57, 0.015);
      hand.scale.set(0.82, 1.12, 0.82);
      arm.add(hand);
      animatedArms.push(arm);
    }
    addPart(new THREE.CylinderGeometry(0.085, 0.095, 0.13, 12), skinMaterial, [0, 1.66, 0]);

    // Tête, oreilles, nez, yeux et ligne de bouche orientés vers l'avant (+Z).
    addPart(new THREE.SphereGeometry(0.235, 20, 16), skinMaterial, [0, 1.91, 0.015], [0.9, 1.12, 0.88]);
    for (const side of [-1, 1]) {
      addPart(new THREE.SphereGeometry(0.052, 10, 8), skinMaterial, [side * 0.222, 1.91, 0]);
      addPart(new THREE.SphereGeometry(0.022, 10, 8), detailMaterial, [side * 0.085, 1.96, 0.211]);
    }
    addPart(new THREE.SphereGeometry(0.035, 10, 8), skinMaterial, [0, 1.88, 0.218], [0.8, 0.8, 0.8]);
    addPart(new THREE.BoxGeometry(0.075, 0.012, 0.012), detailMaterial, [0, 1.82, 0.215]);

    // Coiffures distinctes selon le choix du joueur.
    const hairStyle = typeof appearance?.hair === 'string' ? appearance.hair : 'short';
    if (hairStyle !== 'shaved') {
      addPart(new THREE.SphereGeometry(hairStyle === 'curly' ? 0.255 : 0.24, 16, 12), hairMaterial,
        [0, 2.105, -0.005], [1.02, hairStyle === 'curly' ? 0.72 : 0.52, 0.98]);
      if (hairStyle === 'long') {
        addPart(new THREE.CapsuleGeometry(0.105, 0.34, 4, 8), hairMaterial, [0, 1.82, -0.17]);
        for (const side of [-1, 1]) addPart(new THREE.CapsuleGeometry(0.065, 0.25, 4, 7), hairMaterial, [side * 0.205, 1.86, -0.035]);
      } else if (hairStyle === 'curly') {
        for (let i = 0; i < 7; i++) {
          const angle = (i / 7) * Math.PI * 2;
          addPart(new THREE.SphereGeometry(0.075, 9, 8), hairMaterial,
            [Math.cos(angle) * 0.17, 2.12 + (i % 2) * 0.035, Math.sin(angle) * 0.14]);
        }
      } else {
        addPart(new THREE.SphereGeometry(0.11, 12, 9), hairMaterial, [0, 2.105, 0.15], [1.1, 0.45, 0.75]);
      }
    }
    player.position.set(0, 0, 0);
    scene.add(player);

    // Véhicules GLB réalistes : carrosseries et textures intégrées.
    const vehicle = new THREE.Group();
    const wheelGroups: THREE.Object3D[] = [];
    const frontWheelGroups: THREE.Group[] = [];
    const vehicleLoader = new GLTFLoader();
    const vehicleModelUrls = [
      'https://cdn.mint.gg/owned-artifacts/a60a5a2cef62fb81063937cdadca51d8dce06bd6f2336c466f22bbfd9282a922', // berline moderne blanche
      'https://cdn.mint.gg/owned-artifacts/7ae6770e24d862e6a37159c4ad4b15465576bf93240b7e6a865b146fa28751e0', // compacte électrique verte
      'https://cdn.mint.gg/owned-artifacts/33f674456fafb7081b21627eea28d99ce66939f1f4750dcb8f1c96e36ed9baaa', // compacte électrique bleue
      'https://cdn.mint.gg/owned-artifacts/8613efbd52c92ba1b9c577dc3845483bdc53861edad274584ec178b602b27cef' // voiture sportive gris métallisé
    ];
    const vehicleModelCache = new Map<string, Promise<THREE.Group>>();
    const getVehicleModel = (url: string) => {
      let pending = vehicleModelCache.get(url);
      if (!pending) {
        pending = new Promise<THREE.Group>((resolve, reject) => {
          vehicleLoader.load(url, gltf => resolve(gltf.scene), undefined, reject);
        });
        vehicleModelCache.set(url, pending);
      }
      return pending;
    };
    const createVehicleModelInstance = async (index: number) => {
      const url = vehicleModelUrls[THREE.MathUtils.clamp(Math.trunc(index), 0, vehicleModelUrls.length - 1)];
      const source = await getVehicleModel(url);
      const model = source.clone(true);
      model.updateMatrixWorld(true);
      const initialBounds = new THREE.Box3().setFromObject(model);
      const initialSize = new THREE.Vector3();
      initialBounds.getSize(initialSize);
      if (initialSize.z <= 0 || initialSize.y <= 0) throw new Error('Dimensions du modèle invalides');
      model.scale.setScalar(3.85 / initialSize.z);
      model.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(model);
      const center = bounds.getCenter(new THREE.Vector3());
      model.position.set(-center.x, -bounds.min.y, -center.z);
      model.traverse(object => {
        if (object instanceof THREE.Mesh) {
          object.castShadow = true;
          object.receiveShadow = true;
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          materials.forEach(material => {
            const pbr = material as THREE.MeshStandardMaterial;
            pbr.envMapIntensity = 1.35;
            if (pbr.roughness > 0.42) pbr.roughness = 0.42;
          });
        }
      });
      // Finition automobile complémentaire : optiques, calandre et rétroviseurs.
      // Les accessoires sont dimensionnés depuis la vraie géométrie GLB et suivent
      // donc chacun des quatre modèles du garage, y compris chez les joueurs distants.
      const vehicleSize = bounds.getSize(new THREE.Vector3());
      const lampWidth = Math.max(0.13, vehicleSize.x * 0.13);
      const lampHeight = Math.max(0.07, vehicleSize.y * 0.10);
      const lampDepth = Math.max(0.035, vehicleSize.z * 0.018);
      const headlightMaterial = new THREE.MeshPhysicalMaterial({
        color: 0xeaf5ff, emissive: 0xc9e7ff, emissiveIntensity: 1.8,
        roughness: 0.18, metalness: 0.08, clearcoat: 1
      });
      const tailLightMaterial = new THREE.MeshStandardMaterial({
        color: 0x8e1018, emissive: 0xff1728, emissiveIntensity: 1.15,
        roughness: 0.28, metalness: 0.12
      });
      const grilleMaterial = new THREE.MeshStandardMaterial({
        color: 0x111820, metalness: 0.62, roughness: 0.38
      });
      const mirrorMaterial = new THREE.MeshStandardMaterial({
        color: 0x202a33, metalness: 0.72, roughness: 0.24
      });
      for (const side of [-1, 1]) {
        const headlamp = new THREE.Mesh(
          new THREE.BoxGeometry(lampWidth, lampHeight, lampDepth),
          headlightMaterial
        );
        headlamp.position.set(side * vehicleSize.x * 0.32, vehicleSize.y * 0.52, vehicleSize.z * 0.492);
        model.add(headlamp);
        const rearLamp = new THREE.Mesh(
          new THREE.BoxGeometry(lampWidth * 0.92, lampHeight * 1.08, lampDepth),
          tailLightMaterial
        );
        rearLamp.position.set(side * vehicleSize.x * 0.32, vehicleSize.y * 0.48, -vehicleSize.z * 0.492);
        model.add(rearLamp);
        const mirrorStem = new THREE.Mesh(
          new THREE.BoxGeometry(0.045, 0.055, 0.16),
          mirrorMaterial
        );
        mirrorStem.position.set(side * vehicleSize.x * 0.49, vehicleSize.y * 0.62, vehicleSize.z * 0.18);
        model.add(mirrorStem);
        const mirror = new THREE.Mesh(
          new THREE.BoxGeometry(0.16, 0.10, 0.13),
          new THREE.MeshPhysicalMaterial({ color: 0x263746, metalness: 0.78, roughness: 0.16, clearcoat: 1 })
        );
        mirror.position.set(side * vehicleSize.x * 0.53, vehicleSize.y * 0.65, vehicleSize.z * 0.18);
        model.add(mirror);
      }
      const grille = new THREE.Mesh(
        new THREE.BoxGeometry(vehicleSize.x * 0.30, Math.max(0.07, vehicleSize.y * 0.12), lampDepth * 1.1),
        grilleMaterial
      );
      grille.position.set(0, vehicleSize.y * 0.31, vehicleSize.z * 0.495);
      model.add(grille);
      model.traverse(object => {
        if (object instanceof THREE.Mesh) {
          object.castShadow = true;
          object.receiveShadow = true;
        }
      });
      return model;
    };
    let vehicleLoadVersion = 0;
    const loadVehicleVisual = async (index: number) => {
      const version = ++vehicleLoadVersion;
      const url = vehicleModelUrls[index];
      try {
        const model = await createVehicleModelInstance(index);
        if (version !== vehicleLoadVersion) return;
        vehicle.clear();
        wheelGroups.length = 0;
        frontWheelGroups.length = 0;
        model.updateMatrixWorld(true);
        model.traverse(object => {
          if (!/wheel|tyre|tire|roue/i.test(object.name)) return;
          wheelGroups.push(object);
          const wheelPosition = object.getWorldPosition(new THREE.Vector3());
          // Le véhicule avance vers +Z : les roues avant sont celles situées de ce côté.
          if (wheelPosition.z > 0) frontWheelGroups.push(object as THREE.Group);
        });
        vehicle.add(model);
        vehicle.scale.set(1, 1, 1);
      } catch (error) {
        console.warn('AURA RP : impossible de charger le modèle 3D du véhicule', url, error);
      }
    };
    vehicle.position.set(3, 0, 3);
    scene.add(vehicle);
    let driving = false;
    let vehicleSpeed = 0;
    let vehicleSteer = 0;
    let fuelLevel = 100;
    const fuelStatus = document.getElementById('aura-fuel-status');
    const refuelButton = document.getElementById('aura-refuel-toggle');
    const townHallButton = document.getElementById('aura-townhall-toggle');
    const townHallPanel = document.getElementById('aura-townhall-panel');
    const townHallStatus = document.getElementById('aura-townhall-status');
    const jobStatus = document.getElementById('aura-job-status');
    const jobPanel = document.getElementById('aura-job-options');
    const loadMyJob = async () => {
      if (!supabase) { if (jobStatus) jobStatus.textContent = 'Supabase non configuré.'; return; }
      const { data, error } = await supabase.from('player_jobs').select('job_code,job_title').eq('status', 'active').maybeSingle();
      if (error) { if (jobStatus) jobStatus.textContent = 'Base métiers non installée : exécute la migration Supabase 0003.'; return; }
      if (jobStatus) jobStatus.textContent = data ? `Métier actuel : ${data.job_title}` : 'Aucun métier attribué pour le moment.';
    };
    let missionTarget: { x: number; z: number; label: string } | null = null;
    let missionReached = false;
    let missionBeacon: THREE.Group | null = null;
    const missionStatus = document.getElementById('aura-mission-status');
    const missionStart = document.getElementById('aura-mission-start');
    const missionComplete = document.getElementById('aura-mission-complete');
    const refreshMissionState = async () => {
      if (!supabase || !missionStatus) return;
      const [missionResult, walletResult] = await Promise.all([
        supabase.from('job_missions').select('mission_title,reward,job_code').eq('status','active').maybeSingle(),
        supabase.from('player_wallets').select('balance').maybeSingle()
      ]);
      const setupError = missionResult.error || walletResult.error;
      if (setupError) {
        missionStatus.textContent = 'Missions non installées : exécute la migration Supabase 202612170004_aura_job_missions.sql.';
        if (missionStart) missionStart.hidden = true;
        if (missionComplete) missionComplete.hidden = true;
        return;
      }
      const mission = missionResult.data;
      const wallet = walletResult.data;
      const destinations: Record<string, { x: number; z: number; label: string }> = {
        delivery: { x: 27, z: -23, label: 'Station-service · livraison à déposer' },
        taxi: { x: -29, z: 22.5, label: 'Mairie · prise en charge du client' },
        mechanic: { x: 3, z: 18, label: 'Garage municipal · assistance' },
        medic: { x: -24, z: -18, label: 'Centre de services · intervention' },
        police: { x: 0, z: 0, label: 'Place centrale · patrouille' }
      };
      missionTarget = mission ? destinations[mission.job_code] ?? destinations.police : null;
      missionReached = false;
      missionStatus.textContent = mission
        ? `MISSION EN COURS : ${mission.mission_title}. Objectif : rejoins ${missionTarget?.label ?? 'le point indiqué'} · Récompense : ${mission.reward} AURA · Portefeuille : ${wallet?.balance ?? 0} AURA`
        : `MISSION DISPONIBLE : choisis ton métier à la mairie puis accepte une mission pour recevoir ton objectif. Portefeuille : ${wallet?.balance ?? 0} AURA`;
      if (missionStart) { missionStart.hidden = Boolean(mission); missionStart.textContent = 'ACCEPTER UNE MISSION'; }
      if (missionComplete) missionComplete.hidden = true;
    };
    const startMission = async () => {
      if (!supabase || !missionStatus) return;
      missionStatus.textContent = 'Préparation de ta mission…';
      const { error } = await supabase.rpc('aura_start_job_mission');
      if (error) { missionStatus.textContent = error.message.includes('Choisis d’abord un métier') ? 'Choisis d’abord ton métier dans la rubrique EMPLOI de la mairie.' : error.message; return; }
      await refreshMissionState();
    };
    const completeMission = async () => {
      if (!supabase || !missionStatus) return;
      missionStatus.textContent = 'Validation de la mission…';
      const { data, error } = await supabase.rpc('aura_complete_job_mission');
      if (error) { missionStatus.textContent = error.message; return; }
      const result = Array.isArray(data) ? data[0] : data;
      missionTarget = null;
      missionReached = false;
      missionStatus.textContent = `Mission terminée ! +${result?.earned ?? 0} AURA · Solde : ${result?.wallet_balance ?? 0} AURA`;
      await refreshMissionState();
    };
    missionStart?.addEventListener('click', startMission);
    missionComplete?.addEventListener('click', completeMission);
    void refreshMissionState();
    const applyJob = async (jobCode: string) => {
      if (!supabase || !jobStatus) return;
      jobStatus.textContent = 'Enregistrement de ton affectation…';
      const { data, error } = await supabase.rpc('aura_apply_for_job', { p_job_code: jobCode });
      if (error) { jobStatus.textContent = error.message.includes('personnage') ? 'Crée un personnage avant de choisir un métier.' : error.message; return; }
      const result = Array.isArray(data) ? data[0] : data;
      jobStatus.textContent = result?.job_title ? `Affectation enregistrée : ${result.job_title}` : 'Ton métier a été enregistré.';
    };
    const onJobPanelClick = (event: Event) => {
      const target = event.target as HTMLElement;
      const button = target.closest<HTMLButtonElement>('[data-job-code]');
      if (button?.dataset.jobCode) void applyJob(button.dataset.jobCode);
    };
    jobPanel?.addEventListener('click', onJobPanelClick);
    void loadMyJob();
    const townHallPosition = new THREE.Vector3(-29, 0, 22.5);
    const serviceEntrances = [
      { x: -29, z: 22.5, label: 'Mairie' },
      { x: 27, z: -23, label: 'Station-service' },
      { x: 0, z: 0, label: 'Place centrale' },
      { x: 3, z: 18, label: 'Garage municipal' },
      { x: -24, z: -18, label: 'Centre de services' }
    ];
    const toggleTownHall = () => {
      const position = driving ? vehicle.position : player.position;
      const nearest = serviceEntrances.reduce((best, entry) => {
        const distance = position.distanceTo(new THREE.Vector3(entry.x, 0, entry.z));
        return distance < best.distance ? { entry, distance } : best;
      }, { entry: serviceEntrances[0], distance: Infinity });
      if (nearest.distance > 9 || driving) {
        if (townHallStatus) townHallStatus.textContent = driving ? 'Descends du véhicule pour accéder aux services.' : 'Approche de l’entrée d’un bâtiment de services.';
        return;
      }
      if (townHallStatus) townHallStatus.textContent = `${nearest.entry.label} · choisis un métier ou accepte une mission.`;
      townHallPanel?.classList.toggle('is-open');
    };
    townHallButton?.addEventListener('click', toggleTownHall);
    let interiorMode: 'home' | 'shop' | 'apartment' | null = null;
    let interiorReturn: THREE.Vector3 | null = null;
    const homeDoorPosition = new THREE.Vector3(86, 0, 94.5);
    const shopDoorPosition = new THREE.Vector3(62, 0, 94.5);
    const homeWardrobePosition = new THREE.Vector3(90.3, 0, 84.25);
    const apartmentDoorPosition = new THREE.Vector3(38, 0, 54.5);
    const apartmentWardrobePosition = new THREE.Vector3(41.3, 0, 45);
    const shopCounterPosition = new THREE.Vector3(62, 0, 83.6);
    const clothingPanel = document.getElementById('aura-clothing-panel');
    const clothingPanelTitle = document.getElementById('aura-clothing-title');
    const enterInterior = (kind: 'home' | 'shop' | 'apartment') => {
      if (driving) return;
      interiorReturn = player.position.clone();
      interiorMode = kind;
      player.position.set(kind === 'home' ? 86 : kind === 'shop' ? 62 : 38, 0, kind === 'apartment' ? 50.8 : 90.8);
      player.rotation.y = Math.PI;
    };
    const leaveInterior = () => {
      if (!interiorReturn) return;
      player.position.copy(interiorReturn);
      interiorReturn = null;
      interiorMode = null;
      if (clothingPanel) { clothingPanel.classList.remove('is-open'); clothingPanel.style.display = 'none'; }
    };
    const openClothingPanel = (kind: 'home' | 'shop' | 'apartment') => {
      if (!clothingPanel) return;
      if (clothingPanelTitle) clothingPanelTitle.textContent = kind === 'shop' ? 'AURA STYLE · BOUTIQUE DE VÊTEMENTS' : 'PENDERIE · TENUES PERSONNELLES';
      clothingPanel.style.display = 'flex';
      clothingPanel.classList.add('is-open');
    };
    const changeOutfit = async (style: string) => {
      if (!['streetwear', 'casual', 'elegant'].includes(style)) return;
      const button = Array.from(clothingPanel?.querySelectorAll<HTMLButtonElement>('[data-outfit]') || []).find(item => item.dataset.outfit === style);
      if (button) { button.disabled = true; button.textContent = 'CHARGEMENT…'; }
      const colors: Record<string, { outfitColor: string; shoeColor: string }> = {
        streetwear: { outfitColor: '#263b58', shoeColor: '#f1f1ed' },
        casual: { outfitColor: '#547b69', shoeColor: '#d9d4c8' },
        elegant: { outfitColor: '#252a35', shoeColor: '#b8b8b8' }
      };
      try {
        const nextCharacter = await createAuraCharacter({ ...(appearance || {}), name: username, outfitStyle: style, ...colors[style] });
        playerMixer?.stopAllAction();
        if (playerCharacter?.scene?.parent === player) player.remove(playerCharacter.scene);
        playerCharacter?.dispose();
        installAraCharacter(player, nextCharacter);
        currentOutfitStyle = style;
        try { window.localStorage.setItem('aura-outfit-style', style); } catch { /* choix conservé pendant la session */ }
      } catch (error) {
        console.error('AURA outfit change failed', error);
      } finally {
        if (button) {
          button.disabled = false;
          button.textContent = style === 'streetwear' ? 'STREETWEAR · BLEU' : style === 'casual' ? 'CASUAL · VERT' : 'ÉLÉGANT · NOIR';
        }
      }
    };
    const closeClothingPanel = () => { if (clothingPanel) { clothingPanel.classList.remove('is-open'); clothingPanel.style.display = 'none'; } };
    clothingPanel?.querySelectorAll<HTMLButtonElement>('[data-outfit]').forEach(button => {
      button.addEventListener('click', () => { void changeOutfit(button.dataset.outfit || 'streetwear'); });
    });
    document.getElementById('aura-clothing-close')?.addEventListener('click', closeClothingPanel);
    const tryInteriorInteraction = () => {
      if (driving) return false;
      if (interiorMode === 'home' || interiorMode === 'apartment') {
        const wardrobe = interiorMode === 'home' ? homeWardrobePosition : apartmentWardrobePosition;
        const door = interiorMode === 'home' ? homeDoorPosition : apartmentDoorPosition;
        if (player.position.distanceTo(wardrobe) < 4.2) { openClothingPanel(interiorMode); return true; }
        if (player.position.distanceTo(door) < 5.2) { leaveInterior(); return true; }
        return false;
      }
      if (interiorMode === 'shop') {
        if (player.position.distanceTo(shopCounterPosition) < 5) { openClothingPanel('shop'); return true; }
        if (player.position.distanceTo(shopDoorPosition) < 5.2) { leaveInterior(); return true; }
        return false;
      }
      if (player.position.distanceTo(homeDoorPosition) < 7) { enterInterior('home'); return true; }
      if (player.position.distanceTo(shopDoorPosition) < 7) { enterInterior('shop'); return true; }
      if (player.position.distanceTo(apartmentDoorPosition) < 7) { enterInterior('apartment'); return true; }
      return false;
    };

    document.getElementById('aura-townhall-close')?.addEventListener('click', () => townHallPanel?.classList.remove('is-open'));
    const stationPosition = new THREE.Vector3(27, 0, -23);
    const gpsRouteMaterial = new THREE.LineDashedMaterial({ color: 0x20dfff, dashSize: 1.15, gapSize: 0.72, transparent: true, opacity: 0.95 });
    const gpsRoute = new THREE.Line(new THREE.BufferGeometry(), gpsRouteMaterial);
    gpsRoute.visible = false;
    gpsRoute.renderOrder = 8;
    scene.add(gpsRoute);
    const updateGpsRoute = (position: THREE.Vector3) => {
      const destination = mapDestinationPointRef.current;
      if (!destination) { gpsRoute.visible = false; return; }
      const playerMapX = 50 + position.x * 0.22;
      const playerMapZ = 50 + position.z * 0.22;
      const targetMapX = 50 + destination.x * 0.22;
      const targetMapZ = 50 + destination.z * 0.22;
      document.getElementById('aura-map-route-line')?.setAttribute('points', `${playerMapX},${playerMapZ} ${playerMapX},${targetMapZ} ${targetMapX},${targetMapZ}`);
      const roadX = Math.abs(position.x) < 9 ? 0 : (position.x < 0 ? -9 : 9);
      const roadZ = Math.abs(destination.z) < 9 ? 0 : (destination.z < 0 ? -9 : 9);
      const points = [new THREE.Vector3(position.x,0.105,position.z),new THREE.Vector3(roadX,0.105,position.z),new THREE.Vector3(roadX,0.105,roadZ),new THREE.Vector3(destination.x,0.105,roadZ),new THREE.Vector3(destination.x,0.105,destination.z)];
      gpsRoute.geometry.dispose();
      gpsRoute.geometry = new THREE.BufferGeometry().setFromPoints(points);
      gpsRoute.computeLineDistances();
      gpsRoute.visible = true;
    };
    missionBeacon = new THREE.Group();
    const beaconRing = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.16, 8, 40), new THREE.MeshBasicMaterial({ color: 0x55e6ff, transparent: true, opacity: 0.95 }));
    beaconRing.rotation.x = Math.PI / 2;
    const beaconCore = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.7, 3.2, 12, 1, true), new THREE.MeshBasicMaterial({ color: 0x55e6ff, transparent: true, opacity: 0.28, side: THREE.DoubleSide }));
    beaconCore.position.y = 1.7;
    missionBeacon.add(beaconRing, beaconCore);
    missionBeacon.visible = false;
    scene.add(missionBeacon);
    const refuelVehicle = () => {
      const atStation = vehicle.position.distanceTo(stationPosition) < 8;
      if (!driving || !atStation || Math.abs(vehicleSpeed) > 0.8) {
        if (fuelStatus) fuelStatus.textContent = atStation ? 'Arrête le véhicule pour faire le plein' : 'Approche-toi de la station-service';
        return;
      }
      fuelLevel = 100;
      if (fuelStatus) fuelStatus.textContent = 'RÉSERVOIR · 100%';
    };
    refuelButton?.addEventListener('click', refuelVehicle);
    const vehicleCatalog = [
      { name: 'BERLINE ÉLÉGANCE', type: 'Berline moderne', description: 'Quatre portes · peinture brillante · toit panoramique' },
      { name: 'CITY COMPACTE', type: 'Compacte électrique', description: 'Format urbain · vitres teintées · jantes alliage' },
      { name: 'ELECTRA BLEUE', type: 'Compacte électrique', description: 'Silhouette cinq portes · finition satinée' },
      { name: 'GT SPORT GRISE', type: 'Coupé sportif', description: 'Carrosserie basse · entrées d’air · aileron arrière' }
    ];
    let selectedVehicleIndex = 0;
    const applyVehicleSelection = (index: number) => {
      selectedVehicleIndex = (index + vehicleCatalog.length) % vehicleCatalog.length;
      const selected = vehicleCatalog[selectedVehicleIndex];
      loadVehicleVisual(selectedVehicleIndex);
      const name = document.getElementById('aura-garage-name');
      const type = document.getElementById('aura-garage-type');
      const description = document.getElementById('aura-garage-description');
      if (name) name.textContent = selected.name;
      if (type) type.textContent = selected.type;
      if (description) description.textContent = selected.description;
      if (garageIndex) garageIndex.textContent = `${String(selectedVehicleIndex + 1).padStart(2, '0')} / ${String(vehicleCatalog.length).padStart(2, '0')}`;
    };

    const keys: Record<string, boolean> = {};
    let room: any = null;
    const remotePlayers = new Map<string, THREE.Group>();
    const remoteVehicles = new Map<string, THREE.Group>();
    let remoteReconcileTimer: number | null = null;
    const remoteVehicleModelIndices = new Map<string, number>();
    const remoteVehicleLoadVersions = new Map<string, number>();
    const cloneVehicleVisual = () => {
      const clone = vehicle.clone(true);
      clone.position.set(0, 0, 0);
      clone.rotation.set(0, 0, 0);
      clone.scale.set(1, 1, 1);
      return clone;
    };
    type AraAnimator = { character: any; mixer: THREE.AnimationMixer; locomotion: any; speed: number };
    let playerCharacter: any = null;
    let playerMixer: THREE.AnimationMixer | null = null;
    let playerLocomotion: any = null;
    let weaponHandBone: THREE.Bone | null = null;
    let weaponUpperArmBone: THREE.Bone | null = null;
    let weaponForearmBone: THREE.Bone | null = null;
    let aiming = false;
    const remoteAnimators = new Map<string, AraAnimator>();
    let localVoiceStream: MediaStream | null = null;
    const voicePeers = new Map<string, RTCPeerConnection>();
    const voiceAudio = new Map<string, HTMLAudioElement>();
    const pendingVoiceCandidates = new Map<string, RTCIceCandidateInit[]>();
    let syncVoicePeers = () => {};
    let cleanupVoice = () => {};
    const closeVoicePeer = (sessionId: string, notify = false) => {
      const peer = voicePeers.get(sessionId);
      if (notify && room) room.send('voice-end', { target: sessionId });
      peer?.close();
      voicePeers.delete(sessionId);
      const audio = voiceAudio.get(sessionId);
      if (audio) { audio.pause(); audio.srcObject = null; audio.remove(); voiceAudio.delete(sessionId); }
    };

    let currentOutfitStyle = typeof appearance?.outfitStyle === 'string' ? appearance.outfitStyle : 'streetwear';
    try {
      const savedOutfit = window.localStorage.getItem('aura-outfit-style');
      if (savedOutfit && ['streetwear', 'casual', 'elegant'].includes(savedOutfit)) currentOutfitStyle = savedOutfit;
    } catch { /* Le choix reste valable pendant cette session. */ }
    const createAuraCharacter = async (data: Record<string, unknown>) => {

      const gender = data.gender === 'female' ? 'female' : 'male';
      const female = gender === 'female';
      const ageValue = Number(data.age);
      const ageYears = Number.isFinite(ageValue) ? THREE.MathUtils.clamp(Math.round(ageValue), 18, 80) : 25;
      const style = typeof data.outfitStyle === 'string' ? data.outfitStyle : 'streetwear';
      const outfit = style === 'elegant'
        ? (female ? 'female_elegantsuit01' : 'male_elegantsuit01')
        : style === 'casual' || style === 'jacket'
          ? (female ? 'female_casualsuit01' : 'male_casualsuit01')
          : 'set_street_tee_jeans';
      const tone = typeof data.skinTone === 'string' ? data.skinTone.toLowerCase() : '#d7a47b';
      const skinGroup = tone === '#70452f' || tone === '#a96f4d' ? 'african' : 'caucasian';
      const ageGroup = ageYears >= 60 ? 'old' : ageYears >= 35 ? 'middleage' : 'young';
      const hairChoice = typeof data.hair === 'string' ? data.hair : 'short';
      const hair = hairChoice === 'shaved' ? 'none' : hairChoice === 'long' ? 'long01' : hairChoice === 'curly' ? 'afro01' : 'short01';
      const hairColor = typeof data.hairColor === 'string' ? data.hairColor : '#29202a';
      const outfitColor = typeof data.outfitColor === 'string' ? data.outfitColor : '#263b58';
      const shoeColor = typeof data.shoeColor === 'string' ? data.shoeColor : '#f1f1ed';
      const characterInput = {
        kind: 'ara-character',
        version: 1,
        preset: female ? 'The Female Executive' : 'The Adventurer',
        params: {
          name: typeof data.name === 'string' ? data.name : 'Citoyen AURA',
          gender: female ? 0 : 1,
          ageYears,
          skin: `${ageGroup}_${skinGroup}_${female ? 'female' : 'male'}`,
          hair,
          hairColor,
          outfit,
          outfitPattern: 'solid',
          rig: 'game',
          faceBones: true
        }
      };
      return createCharacter(characterInput, {
        animations: ['idle', 'walk', 'run'],
        detail: 'medium',
        colors: { outfit: outfitColor, shoes: shoeColor }
      });
    };

    const installAraCharacter = (root: THREE.Group, character: any, remoteId?: string) => {
      if (remoteId) {
        root.children.slice().forEach(child => {
          if (!(child instanceof THREE.Sprite)) root.remove(child);
        });
      } else {
        root.children.forEach(child => { child.visible = false; });
      }
      character.scene.name = 'aura-real-human';
      character.scene.position.set(0, 0, 0);
      character.scene.traverse((object: THREE.Object3D) => {
        if (object instanceof THREE.Mesh) {
          object.castShadow = true;
          object.receiveShadow = true;
        }
      });
      root.add(character.scene);
      if (!remoteId) {
        // installAraCharacter masque l'ancien mannequin ; l'arme doit rester visible.
        weaponVisual.visible = true;
        const boneByNames = (names: string[]) => {
          let found: THREE.Bone | null = null;
          character.scene.traverse((object: THREE.Object3D) => {
            if (!(object instanceof THREE.Bone) || found) return;
            const name = object.name.toLowerCase().replace(/[^a-z]/g, '');
            if (names.some(candidate => name.includes(candidate))) found = object;
          });
          return found;
        };
        const foundHand = boneByNames(['mixamorigrighthand', 'righthand', 'handr']);
        weaponHandBone = foundHand as THREE.Bone | null;
        weaponUpperArmBone = boneByNames(['mixamorigrightarm', 'rightupperarm', 'upperarmr']) as THREE.Bone | null;
        weaponForearmBone = boneByNames(['mixamorigrightforearm', 'rightforearm', 'forearmr']) as THREE.Bone | null;
        if (foundHand) {
          player.remove(weaponVisual);
          (foundHand as THREE.Bone).add(weaponVisual);
          weaponVisual.position.set(0, 0, 0.04);
          weaponVisual.rotation.set(-Math.PI / 2, 0, 0);
          console.info('AURA weapon attached to right hand bone', (foundHand as THREE.Bone).name);
        } else {
          console.warn('AURA right hand bone not found; using shoulder-level weapon mount.');
        }
      }
      const mixer = new THREE.AnimationMixer(character.scene);
      const locomotion = character.locomotion(mixer);
      const animator: AraAnimator = { character, mixer, locomotion, speed: 0 };
      if (remoteId) remoteAnimators.set(remoteId, animator);
      else {
        playerCharacter = character;
        playerMixer = mixer;
        playerLocomotion = locomotion;
      }
    };

    createAuraCharacter({ ...(appearance || {}), name: username, outfitStyle: currentOutfitStyle }).then(character => {
      installAraCharacter(player, character);
      console.info('AURA realistic human character loaded', character.height, 'm');
    }).catch(error => {
      console.error('AURA realistic human character could not be generated; keeping the temporary fallback avatar.', error);
    });
    const chatLog = document.getElementById('aura-chat-log');
    const chatBubbles = new Map<string, { sprite: THREE.Sprite; timer: number }>();
    const showPlayerChatBubble = (speaker: string, message: string) => {
      const target = speaker === username ? player : Array.from(remotePlayers.values()).find(avatar => avatar.userData.username === speaker);
      if (!target) return;
      const key = speaker;
      const previous = chatBubbles.get(key);
      if (previous) { window.clearTimeout(previous.timer); target.remove(previous.sprite); previous.sprite.material.map?.dispose(); previous.sprite.material.dispose(); }
      const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 160;
      const context = canvas.getContext('2d');
      if (context) {
        context.fillStyle = 'rgba(7,18,30,0.94)'; context.beginPath(); context.roundRect(12, 12, 616, 128, 28); context.fill();
        context.strokeStyle = '#70cfff'; context.lineWidth = 5; context.stroke();
        context.fillStyle = '#ffffff'; context.font = 'bold 34px Arial'; context.textAlign = 'center';
        const cleanMessage = message.replace(/[\\r\\n]+/g, ' ').slice(0, 62);
        context.fillText(cleanMessage, 320, 88, 570);
      }
      const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
      const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: true, depthWrite: false });
      const sprite = new THREE.Sprite(material); sprite.scale.set(3.2, 0.8, 1); sprite.position.set(0, 3.35, 0); target.add(sprite);
      const timer = window.setTimeout(() => { target.remove(sprite); texture.dispose(); material.dispose(); chatBubbles.delete(key); }, 4200);
      chatBubbles.set(key, { sprite, timer });
    };
    const chatInput = document.getElementById('aura-chat-input') as HTMLInputElement | null;
    const chatSend = document.getElementById('aura-chat-send');
    const addChatLine = (label: string, text: string, system = false) => {
      if (!chatLog) return;
      const line = document.createElement('div');
      line.className = system ? 'aura-chat-line system' : 'aura-chat-line';
      const name = document.createElement('b');
      name.textContent = label;
      const message = document.createElement('span');
      message.textContent = text;
      line.append(name, message);
      chatLog.appendChild(line);
      while (chatLog.children.length > 45) chatLog.firstElementChild?.remove();
      chatLog.scrollTop = chatLog.scrollHeight;
    };
    const sendChat = () => {
      const text = chatInput?.value.trim();
      if (!text || !room) return;
      room.send('chat', { text });
      if (chatInput) chatInput.value = '';
    };
    const onChatSend = () => sendChat();
    const onChatKey = (event: KeyboardEvent) => {
      if (event.key === 'Enter') { event.preventDefault(); sendChat(); }
    };
    chatSend?.addEventListener('click', onChatSend);
    chatInput?.addEventListener('keydown', onChatKey);
    const runtimeEnv = import.meta.env as unknown as { PROD?: boolean; VITE_GAME_SERVER_URL?: string; VITE_TURN_URL?: string; VITE_TURN_USERNAME?: string; VITE_TURN_CREDENTIAL?: string };
    const serverUrl = runtimeEnv.VITE_GAME_SERVER_URL || (runtimeEnv.PROD ? 'wss://aura-rp-realtime.onrender.com' : 'ws://localhost:2567');
    const network = new Client(serverUrl);
    network.joinOrCreate('aura_city', { token: accessToken, appearance }).then((joined: any) => {
      room = joined;
      const stateCallbacks = getStateCallbacks(joined);
      joined.onLeave((code: number) => {
        if (remoteReconcileTimer !== null) {
          window.clearInterval(remoteReconcileTimer);
          remoteReconcileTimer = null;
        }
        setNetworkStatus(`Déconnecté du monde · code ${code}`);
        cleanupVoice();
      });
      joined.onError((code: number, message: string) => {
        setNetworkStatus(`Erreur multijoueur · ${message || code}`);
      });
      const voiceButton = document.getElementById('aura-voice-button') as HTMLButtonElement | null;
      const setVoiceLabel = (label: string, active = false) => { if (voiceButton) { voiceButton.textContent = label; voiceButton.classList.toggle('is-talking', active); } };
      const sendSignal = (target: string, signal: unknown) => joined.send('voice-signal', { target, signal });
      const createPeer = (remoteId: string) => {
        const existing = voicePeers.get(remoteId); if (existing) return existing;
        const turnUrl = runtimeEnv.VITE_TURN_URL?.trim();
        const turnUsername = runtimeEnv.VITE_TURN_USERNAME?.trim();
        const turnCredential = runtimeEnv.VITE_TURN_CREDENTIAL?.trim();
        const iceServers: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
        if (turnUrl && turnUsername && turnCredential) {
          iceServers.push({ urls: turnUrl, username: turnUsername, credential: turnCredential });
        }
        const peer = new RTCPeerConnection({ iceServers, iceCandidatePoolSize: 4 });
        voicePeers.set(remoteId, peer);
        const audioTransceiver = peer.addTransceiver('audio', { direction: 'sendrecv' });
        if (localVoiceStream) localVoiceStream.getAudioTracks().forEach(track => { void audioTransceiver.sender.replaceTrack(track); });
        peer.onicecandidate = event => { if (event.candidate) sendSignal(remoteId, { candidate: event.candidate }); };
        peer.ontrack = event => {
          let audio = voiceAudio.get(remoteId);
          if (!audio) { audio = document.createElement('audio'); audio.autoplay = true; audio.setAttribute('playsinline', ''); audio.style.display = 'none'; document.body.appendChild(audio); voiceAudio.set(remoteId, audio); }
          audio.srcObject = event.streams[0] || new MediaStream([event.track]); void audio.play().catch(() => undefined);
        };
        peer.onconnectionstatechange = () => { if (peer.connectionState === 'failed' || peer.connectionState === 'closed') closeVoicePeer(remoteId); };
        return peer;
      };
      const sendOffer = async (remoteId: string) => { const peer = createPeer(remoteId); if (peer.signalingState !== 'stable') return; const offer = await peer.createOffer(); await peer.setLocalDescription(offer); sendSignal(remoteId, { description: peer.localDescription }); };
      const onVoiceSignal = async (message: any) => {
        const remoteId = typeof message?.from === 'string' ? message.from : ''; const signal = message?.signal;
        if (!remoteId || !signal || typeof signal !== 'object') return;
        try {
          const peer = createPeer(remoteId);
          if (signal.description) {
            await peer.setRemoteDescription(signal.description);
            const pending = pendingVoiceCandidates.get(remoteId) || []; pendingVoiceCandidates.delete(remoteId);
            for (const candidate of pending) await peer.addIceCandidate(candidate);
            if (signal.description.type === 'offer') { const answer = await peer.createAnswer(); await peer.setLocalDescription(answer); sendSignal(remoteId, { description: peer.localDescription }); }
          } else if (signal.candidate) { if (peer.remoteDescription) await peer.addIceCandidate(signal.candidate); else pendingVoiceCandidates.set(remoteId, [...(pendingVoiceCandidates.get(remoteId) || []), signal.candidate]); }
        } catch (error) { console.warn('AURA voice signaling error', error); closeVoicePeer(remoteId); }
      };
      joined.onMessage('voice-signal', onVoiceSignal);
      joined.onMessage('voice-end', (message: any) => { if (typeof message?.from === 'string') closeVoicePeer(message.from); });
      syncVoicePeers = () => {
        joined.state.players.forEach((remote: any, sessionId: string) => {
          if (sessionId === joined.sessionId) return;
          const dx = Number(remote.x) - player.position.x; const dz = Number(remote.z) - player.position.z;
          if (dx * dx + dz * dz > 100) { if (voicePeers.has(sessionId)) closeVoicePeer(sessionId, true); return; }
          if (joined.sessionId.localeCompare(sessionId) < 0 && !voicePeers.has(sessionId)) void sendOffer(sessionId).catch(error => console.warn('AURA voice offer failed', error));
        });
      };
      let voiceEnabled = false;
      let voiceRequestPending = false;
      const startTalking = async (event: Event) => {
        event.preventDefault();
        if (voiceRequestPending) return;
        if (localVoiceStream) {
          voiceEnabled = !voiceEnabled;
          localVoiceStream.getAudioTracks().forEach(track => { track.enabled = voiceEnabled; });
          setVoiceLabel(voiceEnabled ? 'MICRO ON' : 'MICRO OFF', voiceEnabled);
          if (voiceEnabled) syncVoicePeers();
          return;
        }
        if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) {
          setVoiceLabel('Micro HTTPS requis');
          return;
        }
        voiceRequestPending = true;
        setVoiceLabel('Autorisation…');
        try {
          // Sur iPhone/iPad, le micro reste actif après un simple toucher :
          // le joueur n'a pas besoin de maintenir le bouton enfoncé.
          localVoiceStream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
            video: false
          });
          voiceEnabled = true;
          localVoiceStream.getAudioTracks().forEach(track => { track.enabled = true; });
          voicePeers.forEach(peer => {
            const sender = peer.getSenders().find(item => item.track?.kind === 'audio')
              || peer.getTransceivers().find(item => item.receiver.track.kind === 'audio')?.sender;
            if (sender) localVoiceStream!.getAudioTracks().forEach(track => { void sender.replaceTrack(track); });
          });
          setVoiceLabel('MICRO ON', true);
          syncVoicePeers();
        } catch (error) {
          voiceEnabled = false;
          const name = error instanceof DOMException ? error.name : '';
          setVoiceLabel(name === 'NotAllowedError' || name === 'SecurityError' ? 'AUTORISE MICRO' : name === 'NotFoundError' ? 'AUCUN MICRO' : 'MICRO INDISPONIBLE');
          console.warn('AURA microphone access failed', error);
        } finally {
          voiceRequestPending = false;
        }
      };
      const stopTalking = () => {
        // Gardé pour compatibilité avec la fermeture/annulation tactile.
      };
      voiceButton?.addEventListener('click', startTalking);
      cleanupVoice = () => { voiceButton?.removeEventListener('click', startTalking); voicePeers.forEach((_peer, id) => closeVoicePeer(id)); localVoiceStream?.getTracks().forEach(track => track.stop()); };
      setNetworkStatus(`Connecté · ${joined.state.players.size} joueur(s)`);
      joined.onMessage('chat', (message: { username?: string; text?: string }) => {
        const speaker = message.username || 'Joueur';
        const content = (message.text || '').slice(0, 180);
        addChatLine(speaker, content);
        showPlayerChatBubble(speaker, content);
      });
      joined.onMessage('system', (message: { text?: string }) => {
        addChatLine('AURA CITY', message.text || '', true);
      });
      const addRemotePlayer = (remote: any, sessionId: string) => {
        if (sessionId === joined.sessionId || remotePlayers.has(sessionId)) return;
        // Un avatar visible immédiatement, même si le modèle détaillé charge lentement.
        const avatar = new THREE.Group();
        avatar.userData.username = String(remote.username || 'Joueur');
        const fallbackBody = new THREE.Mesh(
          new THREE.CapsuleGeometry(0.32, 0.82, 4, 8),
          new THREE.MeshStandardMaterial({
            color: typeof remote.outfitColor === 'string' ? remote.outfitColor : '#263b58',
            roughness: 0.82
          })
        );
        fallbackBody.position.y = 0.92;
        fallbackBody.castShadow = true;
        avatar.add(fallbackBody);
        const fallbackHead = new THREE.Mesh(
          new THREE.SphereGeometry(0.22, 14, 12),
          new THREE.MeshStandardMaterial({
            color: typeof remote.skinTone === 'string' ? remote.skinTone : '#c88962',
            roughness: 0.9
          })
        );
        fallbackHead.position.y = 1.58;
        fallbackHead.castShadow = true;
        avatar.add(fallbackHead);
        const nameCanvas = document.createElement('canvas');
        nameCanvas.width = 512; nameCanvas.height = 96;
        const nameContext = nameCanvas.getContext('2d');
        if (nameContext) {
          nameContext.fillStyle = 'rgba(7,10,22,.78)';
          nameContext.beginPath(); nameContext.roundRect(8, 8, 496, 80, 22); nameContext.fill();
          nameContext.fillStyle = '#ffffff'; nameContext.font = 'bold 38px Arial';
          nameContext.textAlign = 'center'; nameContext.fillText(String(remote.username || 'Joueur').slice(0, 22), 256, 60);
        }
        const nameTexture = new THREE.CanvasTexture(nameCanvas);
        const nameTag = new THREE.Sprite(new THREE.SpriteMaterial({ map: nameTexture, transparent: true, depthTest: true, depthWrite: false }));
        nameTag.scale.set(2.4, 0.45, 1); nameTag.position.set(0, 2.65, 0);
        avatar.add(nameTag);
        scene.add(avatar);
        remotePlayers.set(sessionId, avatar);
        const remoteVehicle = new THREE.Group();
        remoteVehicle.visible = false;
        // Modèle de secours immédiat : la voiture reste visible même si le GLB tarde ou échoue.
        const fallbackCarBody = new THREE.Mesh(
          new THREE.BoxGeometry(1.9, 0.62, 3.7),
          new THREE.MeshStandardMaterial({ color: 0x2876b8, roughness: 0.48, metalness: 0.35 })
        );
        fallbackCarBody.position.y = 0.72;
        fallbackCarBody.castShadow = true;
        remoteVehicle.add(fallbackCarBody);
        const fallbackCarCabin = new THREE.Mesh(
          new THREE.BoxGeometry(1.48, 0.62, 1.72),
          new THREE.MeshStandardMaterial({ color: 0x182b3b, roughness: 0.32, metalness: 0.18 })
        );
        fallbackCarCabin.position.set(0, 1.27, -0.12);
        remoteVehicle.add(fallbackCarCabin);
        const fallbackWheelMaterial = new THREE.MeshStandardMaterial({ color: 0x15191e, roughness: 0.9 });
        for (const x of [-0.98, 0.98]) for (const z of [-1.18, 1.18]) {
          const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.2, 12), fallbackWheelMaterial);
          wheel.rotation.z = Math.PI / 2;
          wheel.position.set(x, 0.38, z);
          remoteVehicle.add(wheel);
        }
        remoteVehicle.userData.targetPosition = new THREE.Vector3();
        remoteVehicle.userData.targetRotation = 0;
        scene.add(remoteVehicle);
        remoteVehicles.set(sessionId, remoteVehicle);
        const applyRemoteState = () => {
          const remoteDriving = Boolean(remote.driving);
          avatar.visible = !remoteDriving;
          avatar.userData.targetPosition = new THREE.Vector3(
            Number(remote.x) || 0, Number(remote.y) || 0, Number(remote.z) || 0
          );
          avatar.userData.targetRotation = Number(remote.rotation) || 0;
          remoteVehicle.visible = remoteDriving;
          remoteVehicle.userData.targetPosition = new THREE.Vector3(
            Number(remote.vehicleX) || 0, 0, Number(remote.vehicleZ) || 0
          );
          remoteVehicle.userData.targetRotation = Number(remote.vehicleRotation) || 0;
          if (!avatar.userData.hasNetworkPosition) {
            avatar.position.copy(avatar.userData.targetPosition);
            avatar.rotation.y = avatar.userData.targetRotation;
            avatar.userData.hasNetworkPosition = true;
          }
          if (!remoteVehicle.userData.hasNetworkPosition) {
            remoteVehicle.position.copy(remoteVehicle.userData.targetPosition);
            remoteVehicle.rotation.y = remoteVehicle.userData.targetRotation;
            remoteVehicle.userData.hasNetworkPosition = true;
          }
          const requestedModel = THREE.MathUtils.clamp(Math.trunc(Number(remote.vehicleModel) || 0), 0, vehicleModelUrls.length - 1);
          if (remoteVehicleModelIndices.get(sessionId) !== requestedModel) {
            remoteVehicleModelIndices.set(sessionId, requestedModel);
            const loadVersion = (remoteVehicleLoadVersions.get(sessionId) || 0) + 1;
            remoteVehicleLoadVersions.set(sessionId, loadVersion);
            void createVehicleModelInstance(requestedModel).then(model => {
              if (remoteVehicles.get(sessionId) !== remoteVehicle || remoteVehicleLoadVersions.get(sessionId) !== loadVersion) return;
              remoteVehicle.clear();
              remoteVehicle.add(model);
            }).catch(error => console.warn('AURA RP : modèle du véhicule distant indisponible', requestedModel, error));
          }
          const remoteAnimator = remoteAnimators.get(sessionId);
          if (remoteAnimator) remoteAnimator.speed = remoteDriving ? 0 : remote.running ? 3.5 : remote.moving ? 1.3 : 0;
        };
        createAuraCharacter({
          gender: remote.gender === 'female' ? 'female' : 'male',
          age: remote.age,
          skinTone: remote.skinTone,
          outfitColor: remote.outfitColor,
          pantsColor: remote.pantsColor,
          shoeColor: remote.shoeColor,
          hairColor: remote.hairColor,
          hair: remote.hair,
          outfitStyle: remote.outfitStyle,
          name: remote.username
        }).then((character) => {
          if (!remotePlayers.has(sessionId)) { character.dispose(); return; }
          installAraCharacter(avatar, character, sessionId);
        }).catch((error) => console.warn('Impossible de générer le personnage 3D de', remote.username, error));
        applyRemoteState();
        stateCallbacks(remote).onChange(applyRemoteState);
        setNetworkStatus(`Connecté · ${joined.state.players.size} joueur(s)`);
      };
      // Enregistre d'abord les événements, puis réconcilie périodiquement la MapSchema.
      // Cela couvre les joueurs déjà présents à l'arrivée et les notifications onAdd
      // éventuellement manquées pendant la synchronisation initiale du schéma.
      stateCallbacks(joined.state).players.onAdd((remote: any, sessionId: string) => {
        addRemotePlayer(remote, sessionId);
      });
      joined.state.players.forEach((remote: any, sessionId: string) => addRemotePlayer(remote, sessionId));
      remoteReconcileTimer = window.setInterval(() => {
        if (!room || room !== joined) return;
        joined.state.players.forEach((remote: any, sessionId: string) => {
          if (!remotePlayers.has(sessionId)) addRemotePlayer(remote, sessionId);
        });
      }, 750);
      stateCallbacks(joined.state).players.onRemove((_remote: any, sessionId: string) => {
        closeVoicePeer(sessionId, true);
        pendingVoiceCandidates.delete(sessionId);
        const remoteVehicle = remoteVehicles.get(sessionId);
        if (remoteVehicle) {
          scene.remove(remoteVehicle);
          remoteVehicle.clear();
          remoteVehicles.delete(sessionId);
        }
        remoteVehicleModelIndices.delete(sessionId);
        remoteVehicleLoadVersions.delete(sessionId);
        const avatar = remotePlayers.get(sessionId);
        if (avatar) {
          scene.remove(avatar);
          avatar.traverse(object => {
            if (object instanceof THREE.Mesh) {
              // Avatar clones share geometry with the local model; only dispose cloned materials.
              const material = object.material;
              (Array.isArray(material) ? material : [material]).forEach((item: THREE.Material) => item.dispose());
            } else if (object instanceof THREE.Sprite) {
              object.material.map?.dispose();
              object.material.dispose();
            }
          });
          const remoteAnimator = remoteAnimators.get(sessionId);
          if (remoteAnimator) { remoteAnimator.mixer.stopAllAction(); remoteAnimator.character.dispose(); }
          remoteAnimators.delete(sessionId);
          remotePlayers.delete(sessionId);
        }
        setNetworkStatus(`Connecté · ${joined.state.players.size} joueur(s)`);
      });
    }).catch((error: unknown) => {
      const detail = error instanceof Error ? error.message.slice(0, 110) : 'Erreur réseau inconnue';
      setNetworkStatus(`Multijoueur indisponible · ${detail}`);
      console.error('AURA multiplayer connection failed', error);
    });
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
      const key = e.key.toLowerCase();
      if (key === 'e') {
        e.preventDefault();
        if (tryInteriorInteraction()) return;
        const current = driving ? vehicle.position : player.position;
        const nearVehicle = !driving && current.distanceTo(vehicle.position) < 18;
        const nearService = !driving && serviceEntrances.some(entry => current.distanceTo(new THREE.Vector3(entry.x, 0, entry.z)) < 9);
        if (driving) toggleVehicle();
        else if (nearVehicle && nearService && interactionPanel) interactionPanel.style.display = 'block';
        else if (nearVehicle) toggleVehicle();
        else if (nearService) toggleTownHall();
      }
      if (key === 'f') refuelVehicle();
      if (key === 'g') toggleTownHall();
      if (key === 'r') reloadWeapon();
      if (key === 'b') aiming = !aiming;
      if (key === '1') equipWeapon('pistol');
      if (key === '2') equipWeapon('ak47');
      if (key === '3') equipWeapon('smg');
      if (key === '4') equipWeapon('rifle');
      if (key === ' ' || key.startsWith('arrow')) e.preventDefault();
      if (key === ' ' && weaponEquipped) { shooting = true; fireShot(); }
      keys[key] = true;
    };
    const onKeyUp = (e: KeyboardEvent) => { keys[e.key.toLowerCase()] = false; if (e.key === ' ') shooting = false; };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    const touch = { forward: false, back: false, left: false, right: false, sprint: false };
    let joystickX = 0;
    let joystickY = 0;
    let joystickPointer: number | null = null;
    const joystick = document.getElementById('aura-joystick');
    const joystickKnob = document.getElementById('aura-joystick-knob');
    const updateJoystick = (event: PointerEvent) => {
      if (!joystick || joystickPointer !== event.pointerId) return;
      const rect = joystick.getBoundingClientRect();
      const dx = event.clientX - (rect.left + rect.width / 2);
      const dy = event.clientY - (rect.top + rect.height / 2);
      const radius = rect.width * 0.34;
      const length = Math.min(1, Math.hypot(dx, dy) / radius);
      const angle = Math.atan2(dy, dx);
      joystickX = Math.cos(angle) * length;
      joystickY = -Math.sin(angle) * length;
      if (joystickKnob) {
        joystickKnob.style.transform = `translate(calc(-50% + ${joystickX * radius}px), calc(-50% - ${joystickY * radius}px))`;
      }
    };
    const stopJoystick = (event: PointerEvent) => {
      if (joystickPointer !== event.pointerId) return;
      joystickPointer = null;
      joystickX = 0;
      joystickY = 0;
      if (joystickKnob) joystickKnob.style.transform = 'translate(-50%, -50%)';
    };
    const startJoystick = (event: PointerEvent) => {
      event.preventDefault();
      joystickPointer = event.pointerId;
      joystick?.setPointerCapture(event.pointerId);
      updateJoystick(event);
    };
    joystick?.addEventListener('pointerdown', startJoystick);
    joystick?.addEventListener('pointermove', updateJoystick);
    joystick?.addEventListener('pointerup', stopJoystick);
    joystick?.addEventListener('pointercancel', stopJoystick);

    let tiltEnabled = false;
    let tiltBaseBeta: number | null = null;
    let tiltBaseGamma: number | null = null;
    let tiltForward = 0;
    let tiltSide = 0;
    const tiltButton = document.getElementById('aura-tilt-toggle');
    const onDeviceOrientation = (event: DeviceOrientationEvent) => {
      if (!tiltEnabled || event.beta === null || event.gamma === null) return;
      if (tiltBaseBeta === null || tiltBaseGamma === null) {
        tiltBaseBeta = event.beta;
        tiltBaseGamma = event.gamma;
      }
      const deadZone = 4;
      const normalizeTilt = (value: number) => Math.abs(value) < deadZone ? 0 : THREE.MathUtils.clamp((value - Math.sign(value) * deadZone) / 22, -1, 1);
      tiltForward = normalizeTilt(event.beta - tiltBaseBeta);
      tiltSide = normalizeTilt(event.gamma - tiltBaseGamma);
    };
    const enableTilt = async () => {
      try {
        const orientation = DeviceOrientationEvent as typeof DeviceOrientationEvent & { requestPermission?: () => Promise<'granted' | 'denied'> };
        if (typeof orientation.requestPermission === 'function') {
          const permission = await orientation.requestPermission();
          if (permission !== 'granted') throw new Error('Permission capteur refusée');
        }
        tiltBaseBeta = null;
        tiltBaseGamma = null;
        tiltEnabled = true;
        tiltButton?.classList.add('is-active');
        if (tiltButton) tiltButton.textContent = 'Inclinaison activée';
        window.addEventListener('deviceorientation', onDeviceOrientation);
      } catch {
        if (tiltButton) tiltButton.textContent = 'Capteur indisponible';
      }
    };
    tiltButton?.addEventListener('click', enableTilt);
    const bindTouch = (id: string, key: keyof typeof touch) => {
      const el = document.getElementById(id);
      if (!el) return;
      const start = (e: Event) => { e.preventDefault(); touch[key] = true; };
      const end = () => { touch[key] = false; };
      el.addEventListener('pointerdown', start);
      window.addEventListener('pointerup', end);
      return () => { el.removeEventListener('pointerdown', start); window.removeEventListener('pointerup', end); };
    };
    const cleanTouch = [
      bindTouch('move-forward', 'forward'), bindTouch('move-back', 'back'),
      bindTouch('move-left', 'left'), bindTouch('move-right', 'right'), bindTouch('move-sprint', 'sprint')
    ];

    const vehicleButton = document.getElementById('aura-vehicle-toggle');
    const interactionPanel = document.getElementById('aura-interaction-choice');
    const interactionVehicleButton = document.getElementById('aura-choice-vehicle');
    const interactionServiceButton = document.getElementById('aura-choice-service');
    const interactionCloseButton = document.getElementById('aura-choice-close');
    const interactButton = document.getElementById('aura-interact-toggle');
    interactButton?.addEventListener('click', tryInteriorInteraction);
    const closeInteractionChoice = () => { if (interactionPanel) interactionPanel.style.display = 'none'; };
    const chooseVehicle = () => { closeInteractionChoice(); toggleVehicle(); };
    const chooseService = () => { closeInteractionChoice(); toggleTownHall(); };
    interactionVehicleButton?.addEventListener('click', chooseVehicle);
    interactionServiceButton?.addEventListener('click', chooseService);
    interactionCloseButton?.addEventListener('click', closeInteractionChoice);
    const toggleVehicle = () => {
      if (driving) {
        driving = false;
        player.visible = true;
        player.position.copy(vehicle.position);
        player.position.x += Math.cos(vehicle.rotation.y) * 1.8;
        player.position.z -= Math.sin(vehicle.rotation.y) * 1.8;
        vehicleSpeed = 0;
        if (vehicleButton) vehicleButton.textContent = '🚗 Entrer';
      } else if (player.position.distanceTo(vehicle.position) < 18) {
        driving = true;
        player.visible = false;
        if (vehicleButton) vehicleButton.textContent = '↗ Sortir';
      } else if (vehicleButton) {
        vehicleButton.textContent = 'Approche du véhicule';
        window.setTimeout(() => { if (!driving && vehicleButton) vehicleButton.textContent = '🚗 Entrer'; }, 1200);
      }
    };
    vehicleButton?.addEventListener('click', toggleVehicle);
    const cameraPanel = document.getElementById('aura-camera-panel');
    const cameraToggle = document.getElementById('aura-camera-toggle');
    const cameraClose = document.getElementById('aura-camera-close');
    const cameraOptions = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-camera-mode]'));
    const cameraModes = { close: { distance: 4.5, height: 2.0, label: 'PROCHE' }, standard: { distance: 105, height: 32, label: 'STANDARD' }, far: { distance: 145, height: 44, label: 'ÉLOIGNÉE' } };
    let cameraMode: keyof typeof cameraModes = 'standard';
    try {
      const savedMode = window.localStorage.getItem('aura-camera-mode');
      if (savedMode && savedMode in cameraModes) cameraMode = savedMode as keyof typeof cameraModes;
    } catch { /* stockage indisponible : conserver le mode standard */ }
    const applyCameraMode = (mode: keyof typeof cameraModes) => {
      cameraMode = mode;
      cameraOptions.forEach(option => {
        const active = option.dataset.cameraMode === mode;
        option.classList.toggle('is-selected', active);
        option.setAttribute('aria-pressed', String(active));
      });
      try { window.localStorage.setItem('aura-camera-mode', mode); } catch { /* réglage valable pour cette session */ }
    };
    const toggleCameraPanel = () => cameraPanel?.classList.toggle('is-open');
    const closeCameraPanel = () => cameraPanel?.classList.remove('is-open');
    cameraToggle?.addEventListener('click', toggleCameraPanel);
    cameraClose?.addEventListener('click', closeCameraPanel);
    const onCameraModeClick = (event: Event) => {
      const mode = (event.currentTarget as HTMLButtonElement).dataset.cameraMode;
      if (mode && mode in cameraModes) applyCameraMode(mode as keyof typeof cameraModes);
    };
    cameraOptions.forEach(option => option.addEventListener('click', onCameraModeClick));
    applyCameraMode(cameraMode);
    const garagePanel = document.getElementById('aura-garage-panel');
    const garageToggle = document.getElementById('aura-garage-toggle');
    const garageClose = document.getElementById('aura-garage-close');
    const garageIndex = document.getElementById('aura-garage-index');
    const garagePrevious = document.getElementById('aura-garage-previous');
    const garageNext = document.getElementById('aura-garage-next');
    const garageSelect = document.getElementById('aura-garage-select');
    const toggleGarage = () => {
      if (driving) return;
      if (garagePanel) garagePanel.classList.toggle('is-open');
    };
    const closeGarage = () => garagePanel?.classList.remove('is-open');
    const previousVehicle = () => applyVehicleSelection(selectedVehicleIndex - 1);
    const nextVehicle = () => applyVehicleSelection(selectedVehicleIndex + 1);
    const selectGarageVehicle = () => {
      if (garagePanel) garagePanel.classList.remove('is-open');
      vehicle.position.set(player.position.x + 3, 0, player.position.z + 3);
      vehicle.rotation.y = player.rotation.y;
      vehicleSpeed = 0;
      if (vehicleButton) vehicleButton.textContent = '🚗 Entrer';
      if (garageToggle) garageToggle.textContent = 'GARAGE · ' + vehicleCatalog[selectedVehicleIndex].name;
    };
    garageToggle?.addEventListener('click', toggleGarage);
    garageClose?.addEventListener('click', closeGarage);
    garagePrevious?.addEventListener('click', previousVehicle);
    garageNext?.addEventListener('click', nextVehicle);
    garageSelect?.addEventListener('click', selectGarageVehicle);
    applyVehicleSelection(0);

    // Armurerie et munitions : chargeurs de jeu, sans achat réel.
    const weaponCatalog = [
      { id: 'pistol', name: 'Pistolet', type: 'Arme de poing', magazine: 10, reserve: 50, interval: 360, automatic: false },
      { id: 'ak47', name: 'AK-47', type: 'Fusil automatique', magazine: 30, reserve: 120, interval: 105, automatic: true },
      { id: 'smg', name: 'Mitraillette', type: 'Arme automatique', magazine: 40, reserve: 160, interval: 75, automatic: true },
      { id: 'rifle', name: 'Fusil', type: 'Fusil automatique', magazine: 30, reserve: 120, interval: 145, automatic: true }
    ] as const;
    type WeaponId = typeof weaponCatalog[number]['id'];
    let selectedWeapon: typeof weaponCatalog[number] = weaponCatalog[0];
    let weaponEquipped = false;
    const magazines: Record<WeaponId, number> = { pistol: 10, ak47: 30, smg: 40, rifle: 30 };
    const reserves: Record<WeaponId, number> = { pistol: 50, ak47: 120, smg: 160, rifle: 120 };
    const weaponPanel = document.getElementById('aura-weapon-panel');
    const weaponToggle = document.getElementById('aura-weapon-toggle');
    const weaponClose = document.getElementById('aura-weapon-close');
    const ammoHud = document.getElementById('aura-ammo-hud');
    const weaponStatus = document.getElementById('aura-weapon-status');
    const weaponButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-weapon]'));
    const reloadButton = document.getElementById('aura-reload') as HTMLButtonElement | null;
    const fireButton = document.getElementById('aura-fire');
    const aimButton = document.getElementById('aura-aim');
    const startAiming = (event: Event) => { event.preventDefault(); aiming = true; };
    const stopAiming = () => { aiming = false; };
    aimButton?.addEventListener('pointerdown', startAiming);
    aimButton?.addEventListener('pointerup', stopAiming);
    aimButton?.addEventListener('pointerleave', stopAiming);
    const weaponVisual = new THREE.Group();
    weaponVisual.position.set(0.32, 1.22, 0.3);
    weaponVisual.visible = false;
    player.add(weaponVisual);
    const buildWeaponVisual = () => {
      weaponVisual.clear();
      const metal = new THREE.MeshStandardMaterial({ color: selectedWeapon.id === 'pistol' ? 0x333b45 : 0x20272d, metalness: 0.82, roughness: 0.28 });
      const grip = new THREE.MeshStandardMaterial({ color: 0x171b20, roughness: 0.82 });
      const bodyLength = selectedWeapon.id === 'pistol' ? 0.32 : selectedWeapon.id === 'smg' ? 0.58 : 0.78;
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.13, bodyLength), metal);
      body.position.z = bodyLength * 0.32;
      weaponVisual.add(body);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, selectedWeapon.id === 'pistol' ? 0.22 : 0.42, 8), metal);
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.015, bodyLength * 0.72);
      weaponVisual.add(barrel);
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.22, 0.11), grip);
      handle.position.set(0, -0.15, 0);
      handle.rotation.x = -0.18;
      weaponVisual.add(handle);
      if (selectedWeapon.id !== 'pistol') {
        const magazine = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.2, 0.13), grip);
        magazine.position.set(0, -0.15, 0.1);
        weaponVisual.add(magazine);
      }
    };
    const updateWeaponHud = () => {
      if (ammoHud) ammoHud.textContent = `${selectedWeapon.name.toUpperCase()} · ${magazines[selectedWeapon.id]} / ${reserves[selectedWeapon.id]}`;
      weaponButtons.forEach(button => button.classList.toggle('is-selected', button.dataset.weapon === selectedWeapon.id));
      weaponVisual.visible = weaponEquipped;
      if (weaponToggle) weaponToggle.textContent = weaponEquipped ? 'RANGER' : 'ARMURERIE';
      if (weaponStatus) weaponStatus.textContent = `${selectedWeapon.type} · chargeur ${selectedWeapon.magazine} balles`;
      if (reloadButton) reloadButton.disabled = reserves[selectedWeapon.id] <= 0 || magazines[selectedWeapon.id] >= selectedWeapon.magazine;
    };
    const equipWeapon = (id: string) => {
      const next = weaponCatalog.find(item => item.id === id);
      if (!next) return;
      selectedWeapon = next;
      weaponEquipped = true;
      buildWeaponVisual();
      updateWeaponHud();
    };
    weaponButtons.forEach(button => button.addEventListener('click', () => equipWeapon(button.dataset.weapon || '')));
    const toggleWeaponPanel = () => {
      if (weaponEquipped) {
        weaponEquipped = false;
        shooting = false;
        aiming = false;
        updateWeaponHud();
        weaponPanel?.classList.remove('is-open');
      } else {
        weaponPanel?.classList.toggle('is-open');
      }
    };
    const closeWeaponPanel = () => weaponPanel?.classList.remove('is-open');
    weaponToggle?.addEventListener('click', toggleWeaponPanel);
    weaponClose?.addEventListener('click', closeWeaponPanel);
    const reloadWeapon = () => {
      const id = selectedWeapon.id;
      const missing = selectedWeapon.magazine - magazines[id];
      const loaded = Math.min(missing, reserves[id]);
      if (loaded <= 0) {
        if (weaponStatus) weaponStatus.textContent = 'Plus de munitions de réserve.';
        return;
      }
      magazines[id] += loaded;
      reserves[id] -= loaded;
      updateWeaponHud();
      if (weaponStatus) weaponStatus.textContent = `Recharge terminée · ${loaded} balle(s) ajoutée(s).`;
    };
    reloadButton?.addEventListener('click', reloadWeapon);
    let shooting = false;
    let nextShotAt = 0;
    const weaponEffects: Array<{ object: THREE.Object3D; life: number }> = [];
    const fireShot = () => {
      if (!weaponEquipped || driving || weaponPanel?.classList.contains('is-open')) return;
      const id = selectedWeapon.id;
      if (magazines[id] <= 0) {
        shooting = false;
        if (weaponStatus) weaponStatus.textContent = 'Chargeur vide · appuie sur R pour recharger.';
        return;
      }
      magazines[id] -= 1;
      updateWeaponHud();
      const cameraDirection = new THREE.Vector3();
      camera.getWorldDirection(cameraDirection);
      const cameraTarget = camera.position.clone().addScaledVector(cameraDirection, 65);
      const start = weaponVisual.getWorldPosition(new THREE.Vector3());
      const direction = cameraTarget.clone().sub(start).normalize();
      const end = start.clone().addScaledVector(direction, 65);
      const ray = new THREE.Raycaster(start, direction, 0, 65);
      const hits = ray.intersectObjects(scene.children, true).filter(hit => !player.getObjectById(hit.object.id) && !vehicle.getObjectById(hit.object.id));
      if (hits.length) end.copy(hits[0].point);
      const tracer = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([start, end]),
        new THREE.LineBasicMaterial({ color: 0xffd77a, transparent: true, opacity: 0.9 })
      );
      scene.add(tracer);
      weaponEffects.push({ object: tracer, life: 0.075 });
      nextShotAt = performance.now() + selectedWeapon.interval;
      if (!selectedWeapon.automatic) shooting = false;
    };
    const startFiring = (event: Event) => {
      event.preventDefault();
      if (!weaponEquipped || driving || weaponPanel?.classList.contains('is-open')) return;
      shooting = true;
      fireShot();
    };
    const stopFiring = () => { shooting = false; aiming = false; };
    renderer.domElement.addEventListener('contextmenu', event => event.preventDefault());
    fireButton?.addEventListener('pointerdown', startFiring);
    fireButton?.addEventListener('pointerup', stopFiring);
    fireButton?.addEventListener('pointercancel', stopFiring);
    window.addEventListener('pointerup', stopFiring);
    buildWeaponVisual();
    updateWeaponHud();

    const musicButton = document.getElementById('aura-music-toggle') as HTMLButtonElement | null;
    const gameMusic = new Audio(
      'https://raw.githubusercontent.com/zuujis-cc0/opengameart-music-19/main/lo-fi-and-chill-collection/lo-fi_and_chill_lofi_collection/Lo-Fi%20And%20Chill%20%28Lofi%20Collection%29/02%20HoliznaCC0%20-%20Keeping%20Cool.mp3'
    );
    gameMusic.loop = true;
    gameMusic.preload = 'none';
    gameMusic.volume = 0.16;
    let musicStarted = false;
    const toggleAmbientMusic = async () => {
      if (!musicButton) return;
      if (musicStarted) {
        gameMusic.pause();
        musicStarted = false;
        musicButton.textContent = 'MUSIQUE OFF';
        return;
      }
      try {
        await gameMusic.play();
        musicStarted = true;
        musicButton.textContent = 'MUSIQUE ON';
      } catch (error) {
        musicButton.textContent = 'MUSIQUE INDISPONIBLE';
        console.warn('AURA music playback failed', error);
      }
    };
    const onMusicClick = () => { void toggleAmbientMusic(); };
    musicButton?.addEventListener('click', onMusicClick);
    const jumpButton = document.getElementById('move-jump');
    const jumpTouch = () => { if (grounded) { verticalVelocity = 6.2; grounded = false; } };
    jumpButton?.addEventListener('pointerdown', jumpTouch);
    const mapMarker = document.getElementById('aura-map-player') as HTMLDivElement | null;
    const speedometer = document.getElementById('aura-speedometer');
    const clock = new THREE.Clock();
    let verticalVelocity = 0;
    let grounded = true;
    let cameraYaw = Math.PI / 2;
    let cameraPitch = 0;
    let cameraPointer: number | null = null;
    let cameraZoom = 0;
    let previousPointerX = 0;
    let previousPointerY = 0;
    const onCameraPointerDown = (event: PointerEvent) => {
      if (event.pointerType === 'mouse' && event.button !== 0 && event.button !== 2) return;
      event.preventDefault();
      cameraPointer = event.pointerId;
      renderer.domElement.style.cursor = 'grabbing';
      previousPointerX = event.clientX;
      previousPointerY = event.clientY;
      renderer.domElement.setPointerCapture(event.pointerId);
    };
    const onCameraPointerMove = (event: PointerEvent) => {
      if (cameraPointer !== event.pointerId) return;
      cameraYaw -= (event.clientX - previousPointerX) * 0.006;
      cameraPitch = THREE.MathUtils.clamp(cameraPitch + (event.clientY - previousPointerY) * 0.004, -1.5, 2.2);
      previousPointerX = event.clientX;
      previousPointerY = event.clientY;
    };
    const onCameraPointerUp = (event: PointerEvent) => {
      if (cameraPointer !== event.pointerId) return;
      cameraPointer = null;
      renderer.domElement.style.cursor = 'grab';
      if (renderer.domElement.hasPointerCapture(event.pointerId)) renderer.domElement.releasePointerCapture(event.pointerId);
    };
    const onCameraWheel = (event: WheelEvent) => {
      // Pavé tactile : le défilement horizontal à deux doigts fait pivoter la vue.
      // Le défilement vertical et le pincement à deux doigts règlent la distance.
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) {
        cameraZoom = THREE.MathUtils.clamp(cameraZoom + event.deltaY * 0.045, -2, 45);
        return;
      }
      if (Math.abs(event.deltaX) > Math.abs(event.deltaY) * 0.65) {
        cameraYaw -= event.deltaX * 0.008;
        cameraPitch = THREE.MathUtils.clamp(cameraPitch + event.deltaY * 0.003, -1.5, 2.2);
      } else {
        cameraZoom = THREE.MathUtils.clamp(cameraZoom + Math.sign(event.deltaY) * 2.5, -2, 45);
      }
    };
    renderer.domElement.addEventListener('pointerdown', onCameraPointerDown);
    window.addEventListener('pointermove', onCameraPointerMove);
    window.addEventListener('pointerup', onCameraPointerUp);
    renderer.domElement.addEventListener('pointercancel', onCameraPointerUp);
    renderer.domElement.addEventListener('wheel', onCameraWheel, { passive: false });
    let frame = 0;
    let lastNetworkUpdate = 0;
    let lastVoiceSync = 0;
    // Départ en plein jour. Le cycle alterne jour et nuit toutes les 20 minutes.
    // Le lever/coucher du soleil est progressif sur une minute autour de chaque changement.
    let dayNightElapsed = 0;
    const animate = () => {
      frame = requestAnimationFrame(animate);
      const delta = Math.min(clock.getDelta(), 0.05);
      dayNightElapsed += delta;
      if (shooting && selectedWeapon.automatic && performance.now() >= nextShotAt) fireShot();
      for (let i = weaponEffects.length - 1; i >= 0; i -= 1) {
        const effect = weaponEffects[i];
        effect.life -= delta;
        if (effect.object instanceof THREE.Line && effect.object.material instanceof THREE.LineBasicMaterial) {
          effect.object.material.opacity = Math.max(0, effect.life / 0.075);
        }
        if (effect.life <= 0) {
          scene.remove(effect.object);
          if (effect.object instanceof THREE.Line) {
            effect.object.geometry.dispose();
            (effect.object.material as THREE.Material).dispose();
          }
          weaponEffects.splice(i, 1);
        }
      }
      // Affichage permanent en journée : évite le ciel et la ville presque noirs.
      const daylight = 1;
      skyDome.position.copy(camera.position);
      // Le dôme atmosphérique dessine le ciel ; le fond uni sert uniquement de secours.
      if (scene.fog instanceof THREE.Fog) scene.fog.color.copy(dayNightFog.lerpColors(fogNight, fogDay, daylight));
      hemi.intensity = THREE.MathUtils.lerp(0.38, 1.65, daylight);
      sun.intensity = THREE.MathUtils.lerp(0.18, 3.4, daylight);
      sun.position.set(-25, THREE.MathUtils.lerp(-18, 48, daylight), 20);
      sun.color.setRGB(
        THREE.MathUtils.lerp(0.62, 1, daylight),
        THREE.MathUtils.lerp(0.68, 0.91, daylight),
        THREE.MathUtils.lerp(0.82, 0.78, daylight)
      );
      const forward = THREE.MathUtils.clamp((keys.w || keys.z || keys.arrowup || touch.forward ? 1 : 0) - (keys.s || keys.arrowdown || touch.back ? 1 : 0) + joystickY + tiltForward, -1, 1);
      const side = THREE.MathUtils.clamp((keys.d || keys.arrowright || touch.right ? 1 : 0) - (keys.a || keys.q || keys.arrowleft || touch.left ? 1 : 0) + joystickX + tiltSide, -1, 1);
      const direction = new THREE.Vector3(side, 0, forward);
      const sprinting = keys.shift || touch.sprint;
      const currentPosition = driving ? vehicle.position : player.position;
      updateGpsRoute(currentPosition);
      if (missionBeacon && missionTarget) {
        missionBeacon.visible = true;
        missionBeacon.position.set(missionTarget.x, 0.12 + Math.sin(clock.elapsedTime * 2.4) * 0.12, missionTarget.z);
        if (!missionReached && currentPosition.distanceTo(new THREE.Vector3(missionTarget.x, currentPosition.y, missionTarget.z)) < 5) {
          missionReached = true;
          if (missionStatus) missionStatus.textContent = `Objectif atteint : ${missionTarget.label}. Tu peux valider ta mission.`;
          if (missionComplete) { missionComplete.hidden = false; missionComplete.textContent = 'VALIDER LA MISSION'; }
        }
      } else if (missionBeacon) missionBeacon.visible = false;
      const nearestService = serviceEntrances.reduce((best, entry) => {
        const distance = currentPosition.distanceTo(new THREE.Vector3(entry.x, 0, entry.z));
        return distance < best.distance ? { entry, distance } : best;
      }, { entry: serviceEntrances[0], distance: Infinity });
      const nearTownHall = !driving && nearestService.distance < 9;
      if (townHallButton) {
        townHallButton.textContent = nearTownHall ? `＋ ${nearestService.entry.label} · E` : '🏛️ Services';
        townHallButton.classList.toggle('is-available', nearTownHall);
      }
      if (townHallStatus && !townHallPanel?.classList.contains('is-open')) townHallStatus.textContent = nearTownHall ? 'Tu es devant l’entrée. Appuie sur G ou le bouton Mairie.' : 'Approche de l’entrée principale pour accéder aux services.';
      const movingOnFoot = !driving && direction.lengthSq() > 0.001;
      const desiredPlayerAction = sprinting ? 'run' : movingOnFoot ? 'walk' : 'idle';
      if (playerLocomotion) playerLocomotion.speed = driving ? 0 : sprinting ? 3.5 : movingOnFoot ? 1.3 : 0;
      playerMixer?.update(delta);
      playerCharacter?.update(delta);
      remoteAnimators.forEach(animator => {
        animator.locomotion.speed = animator.speed;
        animator.mixer.update(delta);
        animator.character.update(delta);
      });
      // Interpolation locale des entités distantes : mouvements fluides entre deux paquets réseau.
      const networkBlend = 1 - Math.exp(-14 * delta);
      remotePlayers.forEach(avatar => {
        const target = avatar.userData.targetPosition as THREE.Vector3 | undefined;
        if (target) {
          avatar.position.lerp(target, networkBlend);
          const targetRotation = Number(avatar.userData.targetRotation) || 0;
          const angleDelta = Math.atan2(Math.sin(targetRotation - avatar.rotation.y), Math.cos(targetRotation - avatar.rotation.y));
          avatar.rotation.y += angleDelta * networkBlend;
        }
      });
      remoteVehicles.forEach(remoteVehicle => {
        const target = remoteVehicle.userData.targetPosition as THREE.Vector3 | undefined;
        if (target) {
          remoteVehicle.position.lerp(target, networkBlend);
          const targetRotation = Number(remoteVehicle.userData.targetRotation) || 0;
          const angleDelta = Math.atan2(Math.sin(targetRotation - remoteVehicle.rotation.y), Math.cos(targetRotation - remoteVehicle.rotation.y));
          remoteVehicle.rotation.y += angleDelta * networkBlend;
        }
      });
      const gaitSpeed = sprinting ? 13 : 9;
      const gait = clock.elapsedTime * gaitSpeed;
      const gaitAmount = movingOnFoot ? (sprinting ? 0.72 : 0.48) : 0;
      animatedLegs.forEach((leg, index) => {
        const phase = gait + (index === 0 ? 0 : Math.PI);
        leg.rotation.x = Math.cos(phase) * gaitAmount;
      });
      animatedArms.forEach((arm, index) => {
        const phase = gait + (index === 0 ? Math.PI : 0);
        arm.rotation.x = movingOnFoot ? Math.cos(phase) * gaitAmount * 0.78 : Math.sin(clock.elapsedTime * 2 + index) * 0.025;
        arm.rotation.z = movingOnFoot ? (index === 0 ? -1 : 1) * 0.06 : 0;
      });

      if (driving) {
        const throttle = fuelLevel > 0 ? forward : 0;
        vehicleSpeed += throttle * delta * 10;
        fuelLevel = Math.max(0, fuelLevel - Math.abs(vehicleSpeed) * delta * 0.012);
        if (fuelStatus) fuelStatus.textContent = `RÉSERVOIR · ${Math.round(fuelLevel)}%`; 
        const nearStation = vehicle.position.distanceTo(stationPosition) < 8;
        if (refuelButton) {
          refuelButton.textContent = nearStation ? '⛽ Faire le plein' : '⛽ Essence';
          refuelButton.classList.toggle('is-available', nearStation && Math.abs(vehicleSpeed) <= 0.8);
        }
        vehicleSpeed *= Math.pow(throttle === 0 ? 0.91 : 0.985, delta * 60);
        vehicleSpeed = THREE.MathUtils.clamp(vehicleSpeed, -5, 19);
        vehicleSteer = THREE.MathUtils.damp(vehicleSteer, side, 7, delta);
        vehicle.rotation.y -= vehicleSteer * vehicleSpeed * delta * 0.045;
        wheelGroups.forEach(wheel => { wheel.rotation.x -= vehicleSpeed * delta / 0.37; });
        frontWheelGroups.forEach(wheel => { wheel.rotation.y = -vehicleSteer * 0.32; });
        const carForward = new THREE.Vector3(Math.sin(vehicle.rotation.y), 0, Math.cos(vehicle.rotation.y));
        const nextCar = vehicle.position.clone().addScaledVector(carForward, vehicleSpeed * delta);
        const carBlocked = buildingColliders.some(box => nextCar.x > box.minX - 1.1 && nextCar.x < box.maxX + 1.1 && nextCar.z > box.minZ - 1.8 && nextCar.z < box.maxZ + 1.8);
        if (!carBlocked) vehicle.position.copy(nextCar); else vehicleSpeed = 0;
        vehicle.position.x = THREE.MathUtils.clamp(vehicle.position.x, -200, 200);
        vehicle.position.z = THREE.MathUtils.clamp(vehicle.position.z, -200, 210);
        player.position.copy(vehicle.position);
        player.rotation.y = vehicle.rotation.y;
      } else if (direction.lengthSq() > 0) {
        direction.normalize();
        const distance = delta * (sprinting ? 3.5 : 1.3);
        const nextX = player.position.x + direction.x * distance;
        const nextZ = player.position.z + direction.z * distance;
        const blockedX = buildingColliders.some(box => nextX > box.minX && nextX < box.maxX && player.position.z > box.minZ && player.position.z < box.maxZ);
        const blockedZ = buildingColliders.some(box => player.position.x > box.minX && player.position.x < box.maxX && nextZ > box.minZ && nextZ < box.maxZ);
        if (!blockedX) player.position.x = nextX;
        if (!blockedZ) player.position.z = nextZ;
        player.rotation.y = Math.atan2(direction.x, direction.z);
      }
      verticalVelocity -= 18 * delta;
      player.position.y += verticalVelocity * delta;
      const groundHeight = mountainGroundHeight(player.position.x, player.position.z);
      if (player.position.y <= groundHeight) {
        player.position.y = groundHeight;
        verticalVelocity = 0;
        grounded = true;
      }
      player.position.x = THREE.MathUtils.clamp(player.position.x, -200, 200);
      player.position.z = THREE.MathUtils.clamp(player.position.z, -200, 360);
      if (speedometer) speedometer.textContent = driving ? `${Math.round(Math.abs(vehicleSpeed) * 3.6)} KM/H` : 'À PIED';
      if (mapMarker) {
        const mapX = 50 + player.position.x * 0.22;
        const mapZ = 50 + player.position.z * 0.22;
        mapMarker.style.left = `${mapX}%`;
        mapMarker.style.top = `${mapZ}%`;
        const largeMapMarker = document.getElementById('aura-map-player-large');
        if (largeMapMarker) { largeMapMarker.style.left = `${mapX}%`; largeMapMarker.style.top = `${mapZ}%`; }
      }
      if (room && performance.now() - lastNetworkUpdate > 50) {
        lastNetworkUpdate = performance.now();
        room.send('move', {
          x: player.position.x, z: player.position.z,
          rotation: player.rotation.y, moving: !driving && direction.lengthSq() > 0, running: !driving && sprinting,
          driving, vehicleX: vehicle.position.x, vehicleZ: vehicle.position.z,
          vehicleRotation: vehicle.rotation.y, vehicleModel: selectedVehicleIndex
        });
      }
      if (room && performance.now() - lastVoiceSync > 500) { lastVoiceSync = performance.now(); syncVoicePeers(); }
      const cameraSettings = cameraModes[cameraMode];
      const cameraDistance = Math.max(2.5, (aiming && !driving ? 2.65 : cameraSettings.distance) + cameraZoom);
      const cameraFocus = driving ? vehicle.position : player.position;
      const shoulder = aiming && !driving ? 0.62 : 0;
      const target = new THREE.Vector3(
        cameraFocus.x + Math.sin(cameraYaw) * cameraDistance + Math.cos(cameraYaw) * shoulder,
        cameraFocus.y + (aiming && !driving ? 1.55 : cameraSettings.height) + cameraPitch,
        cameraFocus.z + Math.cos(cameraYaw) * cameraDistance - Math.sin(cameraYaw) * shoulder
      );
      // Empêche la caméra de traverser les façades et le relief : on raccourcit
      // sa distance dès qu'un obstacle statique coupe le segment joueur-caméra.
      const cameraOrigin = new THREE.Vector3(cameraFocus.x, cameraFocus.y + (driving ? 1.05 : 1.3), cameraFocus.z);
      const cameraRay = new THREE.Vector3().subVectors(target, cameraOrigin);
      const desiredDistance = cameraRay.length();
      cameraRay.normalize();
      const cameraRaycaster = new THREE.Raycaster(cameraOrigin, cameraRay, 0.25, desiredDistance);
      let safeDistance = desiredDistance;
      const mountainHit = cameraRaycaster.intersectObject(mountains, false)[0];
      if (mountainHit) safeDistance = Math.min(safeDistance, Math.max(1.25, mountainHit.distance - 0.45));
      const rayMinX = Math.min(cameraOrigin.x, target.x), rayMaxX = Math.max(cameraOrigin.x, target.x);
      const rayMinZ = Math.min(cameraOrigin.z, target.z), rayMaxZ = Math.max(cameraOrigin.z, target.z);
      for (const box of buildingColliders) {
        // Filtre spatial avant le raycast : la majorité des bâtiments éloignés
        // ne sont jamais testés à chaque image.
        if (box.maxX < rayMinX || box.minX > rayMaxX || box.maxZ < rayMinZ || box.minZ > rayMaxZ) continue;
        const hit = cameraRaycaster.ray.intersectBox(new THREE.Box3(
          new THREE.Vector3(box.minX, -2, box.minZ), new THREE.Vector3(box.maxX, 100, box.maxZ)
        ), new THREE.Vector3());
        if (hit) {
          const distance = hit.distanceTo(cameraOrigin);
          if (distance > 0.25) safeDistance = Math.min(safeDistance, Math.max(1.25, distance - 0.45));
        }
      }
      if (safeDistance < desiredDistance) target.copy(cameraOrigin).addScaledVector(cameraRay, safeDistance);
      camera.position.lerp(target, 1 - Math.pow(0.001, delta));
      camera.lookAt(cameraFocus.x + Math.sin(cameraYaw) * 0.35, driving ? 1.05 : (aiming ? 1.42 : 1.3), cameraFocus.z + Math.cos(cameraYaw) * 0.35);
      if (weaponUpperArmBone && weaponForearmBone) {
        weaponUpperArmBone.rotation.x = aiming ? -0.72 : 0;
        weaponUpperArmBone.rotation.z = aiming ? -0.42 : 0;
        weaponForearmBone.rotation.x = aiming ? -0.58 : 0;
      }
      try { composer.render(); } catch (renderError) {
        console.warn('AURA CITY : pipeline graphique indisponible, rendu direct activé.', renderError);
        renderer.render(scene, camera);
      }
    };
    animate();

    const resize = () => {
      if (!host) return;
      camera.aspect = host.clientWidth / host.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(host.clientWidth, host.clientHeight);
      composer.setSize(host.clientWidth, host.clientHeight);
    };
    window.addEventListener('resize', resize);

    return () => {
      cancelAnimationFrame(frame);
      gameMusic.pause();
      gameMusic.currentTime = 0;
      musicButton?.removeEventListener('click', onMusicClick);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointerup', stopFiring);
      fireButton?.removeEventListener('pointerdown', startFiring);
      fireButton?.removeEventListener('pointerup', stopFiring);
      fireButton?.removeEventListener('pointercancel', stopFiring);
      aimButton?.removeEventListener('pointerdown', startAiming);
      aimButton?.removeEventListener('pointerup', stopAiming);
      aimButton?.removeEventListener('pointerleave', stopAiming);
      weaponToggle?.removeEventListener('click', toggleWeaponPanel);
      weaponClose?.removeEventListener('click', closeWeaponPanel);
      reloadButton?.removeEventListener('click', reloadWeapon);
      weaponEffects.forEach(effect => {
        scene.remove(effect.object);
        if (effect.object instanceof THREE.Line) {
          effect.object.geometry.dispose();
          (effect.object.material as THREE.Material).dispose();
        }
      });
      window.removeEventListener('pointermove', onCameraPointerMove);
      window.removeEventListener('pointerup', onCameraPointerUp);
      renderer.domElement.removeEventListener('wheel', onCameraWheel);
      window.removeEventListener('deviceorientation', onDeviceOrientation);
      tiltButton?.removeEventListener('click', enableTilt);
      joystick?.removeEventListener('pointerdown', startJoystick);
      joystick?.removeEventListener('pointermove', updateJoystick);
      joystick?.removeEventListener('pointerup', stopJoystick);
      joystick?.removeEventListener('pointercancel', stopJoystick);
      renderer.domElement.removeEventListener('pointerdown', onCameraPointerDown);
      renderer.domElement.removeEventListener('pointercancel', onCameraPointerUp);
      cleanTouch.forEach(fn => fn?.());
      jumpButton?.removeEventListener('pointerdown', jumpTouch);
      vehicleButton?.removeEventListener('click', toggleVehicle);
      interactionVehicleButton?.removeEventListener('click', chooseVehicle);
      interactionServiceButton?.removeEventListener('click', chooseService);
      interactionCloseButton?.removeEventListener('click', closeInteractionChoice);
      interactButton?.removeEventListener('click', tryInteriorInteraction);
      document.getElementById('aura-clothing-close')?.removeEventListener('click', closeClothingPanel);
      townHallButton?.removeEventListener('click', toggleTownHall);
      missionStart?.removeEventListener('click', startMission);
      missionComplete?.removeEventListener('click', completeMission);
      jobPanel?.removeEventListener('click', onJobPanelClick);
      refuelButton?.removeEventListener('click', refuelVehicle);
      cameraToggle?.removeEventListener('click', toggleCameraPanel);
      cameraClose?.removeEventListener('click', closeCameraPanel);
      cameraOptions.forEach(option => option.removeEventListener('click', onCameraModeClick));
      garageToggle?.removeEventListener('click', toggleGarage);
      garageClose?.removeEventListener('click', closeGarage);
      garagePrevious?.removeEventListener('click', previousVehicle);
      garageNext?.removeEventListener('click', nextVehicle);
      garageSelect?.removeEventListener('click', selectGarageVehicle);
      scene.traverse(obj => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
          materials.forEach(m => m.dispose());
        }
      });
      cleanupVoice();
      if (remoteReconcileTimer !== null) {
        window.clearInterval(remoteReconcileTimer);
        remoteReconcileTimer = null;
      }
      chatBubbles.forEach(({ sprite, timer }) => { window.clearTimeout(timer); sprite.parent?.remove(sprite); sprite.material.map?.dispose(); sprite.material.dispose(); });
      chatBubbles.clear();
      room?.leave();
      remotePlayers.forEach(avatar => {
        scene.remove(avatar);
        avatar.traverse(object => {
          if (object instanceof THREE.Mesh) {
            object.geometry.dispose();
            const material = object.material;
            (Array.isArray(material) ? material : [material]).forEach(item => item.dispose());
          } else if (object instanceof THREE.Sprite) {
            object.material.map?.dispose();
            object.material.dispose();
          }
        });
      });
      playerCharacter?.dispose();
      remoteAnimators.forEach(animator => animator.character.dispose());
      remoteAnimators.clear();
      composer.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  return <div className="game-shell">
    <div className="game-topbar">
      <div><strong>AURA <span>RP</span></strong><small>VILLE LIBRE · VERSION 1.0.0</small></div>
      <div className="game-top-actions"><details className="aura-settings-menu"><summary aria-label="Ouvrir les paramètres">⚙ PARAMÈTRES</summary><div className="aura-settings-content"><b>MENU DU JEU</b><button type="button" onClick={() => { document.getElementById("aura-camera-panel")?.classList.toggle("is-open"); document.querySelector(".aura-settings-menu")?.removeAttribute("open"); }}>📷 Caméra</button><button type="button" onClick={() => { document.getElementById("aura-garage-panel")?.classList.toggle("is-open"); document.querySelector(".aura-settings-menu")?.removeAttribute("open"); }}>🚘 Garage</button><button type="button" onClick={() => { document.getElementById("aura-weapon-panel")?.classList.toggle("is-open"); document.querySelector(".aura-settings-menu")?.removeAttribute("open"); }}>🎒 Armurerie</button><button type="button" onClick={() => { document.getElementById("aura-chat-panel")?.classList.toggle("is-open"); document.querySelector(".aura-settings-menu")?.removeAttribute("open"); }}>💬 Chat</button><button type="button" onClick={onExit}>Quitter la partie</button></div></details><button className="hud-exit" onClick={onExit}>✕</button></div>
    </div>
    <div id="aura-camera-panel" className="aura-camera-panel"><div className="camera-panel-head"><span>RÉGLAGES · CAMÉRA</span><button id="aura-camera-close" aria-label="Fermer les réglages caméra">✕</button></div><p>Choisis la distance de vue qui te convient.</p><div className="camera-mode-options"><button type="button" data-camera-mode="close" aria-pressed="false"><b>PROCHE</b><small>Personnage plus grand</small></button><button type="button" data-camera-mode="standard" aria-pressed="true"><b>STANDARD</b><small>Vue équilibrée</small></button><button type="button" data-camera-mode="far" aria-pressed="false"><b>ÉLOIGNÉE</b><small>Plus de visibilité</small></button></div></div>\n    <div id="aura-clothing-panel" className="aura-clothing-panel" style={{position:"absolute",zIndex:40,left:"50%",top:"50%",transform:"translate(-50%,-50%)",width:"min(430px,calc(100% - 28px))",padding:22,borderRadius:20,border:"1px solid #78cfff",background:"linear-gradient(145deg,#102338f5,#07131ff7)",color:"#fff",boxShadow:"0 20px 70px #000b",display:"none",flexDirection:"column",gap:12}}>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:12}}><div><small style={{color:"#8fdcff",letterSpacing:2}}>NEBULA STUDIO · MODE</small><h2 id="aura-clothing-title" style={{margin:"5px 0",fontSize:18}}>PENDERIE</h2></div><button id="aura-clothing-close" type="button" aria-label="Fermer" style={{border:0,borderRadius:10,padding:"9px 12px",background:"#263b50",color:"#fff"}}>✕</button></div>
      <p style={{margin:0,color:"#c4d6e5",fontSize:13}}>Essaie une tenue et équipe-la immédiatement. Ton dernier choix est conservé sur cet appareil.</p>
      <button type="button" data-outfit="streetwear" style={{padding:14,borderRadius:12,border:"1px solid #527b9a",background:"#1b3853",color:"#fff",textAlign:"left",fontWeight:800}}>👕 STREETWEAR · BLEU</button>
      <button type="button" data-outfit="casual" style={{padding:14,borderRadius:12,border:"1px solid #588c73",background:"#1b4439",color:"#fff",textAlign:"left",fontWeight:800}}>🧥 CASUAL · VERT</button>
      <button type="button" data-outfit="elegant" style={{padding:14,borderRadius:12,border:"1px solid #8a8b9b",background:"#30313d",color:"#fff",textAlign:"left",fontWeight:800}}>✨ ÉLÉGANT · NOIR</button>
      <small style={{color:"#9db2c5"}}>Boutique : essayage des modèles. Penderie : changement de tenue à domicile.</small>
    </div>
    <div id="aura-townhall-panel" className="aura-townhall-panel"><div className="townhall-head"><span>NEBULA STUDIO · SERVICES MUNICIPAUX</span><button id="aura-townhall-close" aria-label="Fermer la mairie">✕</button></div><div className="townhall-icon">🏛️</div><h2>MAIRIE D’AURA CITY</h2><p id="aura-townhall-status">Approche de l’entrée principale pour accéder aux services.</p><div className="townhall-service"><b>INFORMATIONS CITOYENNES</b><span>Accueil et renseignements sur les quartiers de la ville.</span></div><div className="townhall-service"><b>EMPLOI & VIE LOCALE</b><span>Choisis une carrière. Ton affectation est enregistrée sur ton compte.</span><p id="aura-job-status" className="job-status">Chargement de ton métier…</p><div id="aura-job-options" className="job-options"><button type="button" data-job-code="delivery">📦 Livreur</button><button type="button" data-job-code="taxi">🚕 Taxi</button><button type="button" data-job-code="mechanic">🔧 Mécanicien</button><button type="button" data-job-code="medic">🩺 Médecin</button><button type="button" data-job-code="police">🚓 Policier</button></div><div className="job-mission-box"><b>MISSIONS PROFESSIONNELLES</b><p id="aura-mission-status">Chargement des missions…</p><button id="aura-mission-start" type="button">COMMENCER UNE MISSION</button><button id="aura-mission-complete" type="button" hidden>TERMINER LA MISSION</button><small>Rejoins le repère lumineux dans la ville pour débloquer la validation de ta mission. Le serveur vérifie aussi le délai minimum de 45 secondes.</small></div></div><div className="townhall-service"><b>LOGEMENT & DOCUMENTS</b><span>Les démarches persistantes seront ajoutées avec le système de profil serveur.</span></div><button id="aura-townhall-close-bottom" className="townhall-confirm" onClick={() => document.getElementById('aura-townhall-panel')?.classList.remove('is-open')}>FERMER</button></div>
    <div id="aura-garage-panel" className="aura-garage-panel">
      <div className="garage-panel-head"><span>NEBULA STUDIO · VÉHICULES</span><button id="aura-garage-close" aria-label="Fermer le garage">✕</button></div>
      <div className="garage-preview-icon">🚘</div>
      <small id="aura-garage-type">Coupé sportive</small>
      <h2 id="aura-garage-name">NEBULA SPORT</h2>
      <p id="aura-garage-description">Agile et rapide · équilibre sport</p>
      <div className="garage-picker"><button id="aura-garage-previous" aria-label="Véhicule précédent">‹</button><span>MODÈLE <b id="aura-garage-index">01 / 04</b></span><button id="aura-garage-next" aria-label="Véhicule suivant">›</button></div>
      <button id="aura-garage-select" className="garage-confirm">SORTIR CE VÉHICULE</button>
    </div>
    <div id="aura-weapon-panel" className="aura-weapon-panel">
      <div className="weapon-panel-head"><span>ARMURERIE · ÉQUIPEMENT</span><button id="aura-weapon-close" aria-label="Fermer l’armurerie">✕</button></div>
      <p>Choisis ton arme et son chargeur.</p>
      <div className="weapon-options">
        <button type="button" data-weapon="pistol"><b>🔫 PISTOLET</b><small>10 balles · coup par coup</small></button>
        <button type="button" data-weapon="ak47"><b>AK-47</b><small>30 balles · automatique</small></button>
        <button type="button" data-weapon="smg"><b>MITRAILLETTE</b><small>40 balles · automatique</small></button>
        <button type="button" data-weapon="rifle"><b>FUSIL</b><small>30 balles · automatique</small></button>
      </div>
      <div id="aura-weapon-status" className="weapon-status">Pistolet · chargeur 10 balles</div>
      <button id="aura-reload" className="weapon-reload" type="button">RECHARGER · R</button>
    </div>
    <button id="aura-weapon-toggle" type="button" aria-label="Ouvrir l’armurerie ou ranger l’équipement" style={{position:"absolute",zIndex:12,right:16,top:82,minWidth:112,height:38,padding:"0 12px",borderRadius:12,border:"1px solid #6ecbff",background:"#10263b",color:"#fff",fontSize:11,fontWeight:800,letterSpacing:1,boxShadow:"0 5px 18px #0008",touchAction:"manipulation"}}>ARMURERIE</button>
    <div id="aura-ammo-hud" className="aura-ammo-hud">PISTOLET · 10 / 50</div>
    <div id="aura-speedometer" className="aura-speedometer">À PIED</div><div id="aura-fuel-status" className="aura-fuel-status">RÉSERVOIR · 100%</div>
    <button id="aura-music-toggle" type="button" aria-label="Activer la musique" title="Ambiance musicale" style={{position:"absolute",zIndex:12,right:96,bottom:18,minWidth:76,height:46,display:"grid",placeItems:"center",padding:"0 10px",borderRadius:24,border:"1px solid #6ecbff",background:"#10263b",color:"#fff",fontSize:12,fontWeight:800,boxShadow:"0 5px 18px #0008",touchAction:"manipulation"}}>MUSIQUE OFF</button>
    <button id="aura-voice-button" className="aura-voice-button" type="button" aria-label="Activer ou couper le microphone" title="Activer ou couper le microphone" style={{position:"absolute",zIndex:12,right:16,bottom:18,width:72,height:46,display:"grid",placeItems:"center",padding:0,borderRadius:"50%",border:"1px solid #6ecbff",background:"#10263b",color:"#fff",fontSize:20,fontWeight:800,boxShadow:"0 5px 18px #0008",touchAction:"none",userSelect:"none"}}>MIC OFF</button>
    <button className="aura-map-open" onClick={() => setMapOpen(true)}><span>⌖</span> CARTE</button>
    <div className="game-minimap" aria-label="Mini-carte de la ville"><span className="map-label">AURA CITY</span><i className="map-road map-road-one"/><i className="map-road map-road-two"/><i className="map-road map-road-three"/><b id="aura-map-player" /></div>
    {mapOpen && <div className="aura-map-overlay">
      <div className="aura-map-window">
        <header className="aura-map-header"><div><small>NEBULA STUDIO / NAVIGATION</small><h2>CARTE D’AURA CITY</h2></div><button onClick={() => setMapOpen(false)} aria-label="Fermer la carte">✕</button></header>
        <div className="aura-map-layout">
          <div className="aura-map-canvas"><div className="aura-map-world" style={{transform: 'scale('+mapZoom+')'}}>
            <div className="aura-map-water"/><div className="aura-map-roads aura-road-v1"/><div className="aura-map-roads aura-road-v2"/><div className="aura-map-roads aura-road-v3"/><div className="aura-map-roads aura-road-h1"/><div className="aura-map-roads aura-road-h2"/><div className="aura-map-roads aura-road-h3"/><div className="aura-map-roads aura-road-diag"/>
            <div className="aura-map-district district-north">QUARTIER NORD</div><div className="aura-map-district district-centre">CENTRE-VILLE</div><div className="aura-map-district district-south">QUARTIER SUD</div>
            {mapLayers.services && <><button className="aura-map-poi" style={{left:'67.1%',top:'71.6%'}} onClick={() => { setMapDestination('Appartement témoin · quartier résidentiel'); setMapDestinationPoint({x:38,z:48,label:'Appartement témoin'}); }}>🏢<span>Appartement · GPS</span></button><button className="aura-map-poi" style={{left:"88.7%",top:"89.6%"}} onClick={() => { setMapDestination("Maison témoin · quartier résidentiel"); setMapDestinationPoint({x:86,z:88,label:"Maison témoin"}); }}>🏠<span>Maison · GPS</span></button><button className="aura-map-poi" style={{left:"77.9%",top:"89.6%"}} onClick={() => { setMapDestination("AURA STYLE · boutique de vêtements"); setMapDestinationPoint({x:62,z:88,label:"AURA STYLE"}); }}>👕<span>Boutique · GPS</span></button><button className="aura-map-poi poi-townhall" style={{left:'36.95%',top:'60.1%'}} onClick={() => { setMapDestination('Mairie · services municipaux'); setMapDestinationPoint({x:-29,z:22.5,label:'Mairie'}); }}>🏛️<span>Mairie · GPS</span></button><button className="aura-map-poi poi-fuel" style={{left:'62.15%',top:'39.65%'}} onClick={() => { setMapDestination('Station-service · faire le plein'); setMapDestinationPoint({x:27,z:-23,label:'Station-service'}); }}>⛽<span>Station · GPS</span></button></>}
            {mapLayers.transport && <button className="aura-map-poi poi-garage" style={{left:'51.35%',top:'58.1%'}} onClick={() => { setMapDestination('Garage · véhicules'); setMapDestinationPoint({x:3,z:18,label:'Garage'}); }}>🚘<span>Garage · GPS</span></button>}
            {mapLayers.repere && <button className="aura-map-poi poi-centre" style={{left:'50%',top:'50%'}} onClick={() => { setMapDestination('Place centrale'); setMapDestinationPoint({x:0,z:0,label:'Place centrale'}); }}>📍<span>Place centrale · GPS</span></button>}
            {mapDestinationPoint && <svg className="aura-map-route" style={{position:'absolute',inset:0,width:'100%',height:'100%',pointerEvents:'none',zIndex:4}} viewBox="0 0 100 100" preserveAspectRatio="none" aria-label="Itinéraire GPS"><polyline id="aura-map-route-line" points={`${50 + mapDestinationPoint.x * 0.45},${50 + mapDestinationPoint.z * 0.45} 50,${50 + mapDestinationPoint.z * 0.45} 50,50`} fill="none" stroke="#38d9ff" strokeWidth="0.8" strokeDasharray="2 1.2" vectorEffect="non-scaling-stroke"/><circle cx={50 + mapDestinationPoint.x * 0.45} cy={50 + mapDestinationPoint.z * 0.45} r="1.7" fill="#38d9ff"/></svg>}
            <b id="aura-map-player-large" className="aura-map-player-large" style={{left:'50%',top:'50%'}} title="Ta position">▲</b>
          </div><div className="aura-map-zoom"><button onClick={() => setMapZoom(z => Math.min(1.8,z+0.15))}>+</button><button onClick={() => setMapZoom(z => Math.max(0.8,z-0.15))}>−</button><button onClick={() => setMapZoom(1)}>⟲</button></div></div>
          <aside className="aura-map-legend"><b>LÉGENDE</b><label><input type="checkbox" checked={mapLayers.services} onChange={e=>setMapLayers(v=>({...v,services:e.target.checked}))}/> 🏛️ Services & lieux</label><label><input type="checkbox" checked={mapLayers.transport} onChange={e=>setMapLayers(v=>({...v,transport:e.target.checked}))}/> 🚘 Transport</label><label><input type="checkbox" checked={mapLayers.repere} onChange={e=>setMapLayers(v=>({...v,repere:e.target.checked}))}/> 📍 Repères</label><div className="aura-map-destination"><small>LIEU SÉLECTIONNÉ</small><strong>{mapDestination}</strong><span>Le marqueur ▲ indique ta position en temps réel.</span></div></aside>
        </div><footer className="aura-map-footer"><span>CARTE DU MONDE JOUABLE · ZOOM + / −</span><button onClick={() => setMapOpen(false)}>RETOURNER EN VILLE</button></footer>
      </div>
    </div>}
    <div id="aura-chat-panel" className="aura-chat-panel"><div className="aura-chat-head"><b>CHAT · AURA CITY</b><button type="button" className="aura-chat-collapse" aria-label="Réduire le chat" onClick={() => document.getElementById("aura-chat-panel")?.classList.toggle("is-open")}>−</button><span>PROXIMITÉ VILLE</span></div><div id="aura-chat-log" className="aura-chat-log"><div className="aura-chat-line system"><b>AURA CITY</b><span>Bienvenue dans la ville. Respecte les règles RP.</span></div></div><div className="aura-chat-compose"><input id="aura-chat-input" maxLength={180} placeholder="Écrire un message..." aria-label="Message de chat"/><button id="aura-chat-send" type="button">ENVOYER</button></div></div><div className="game-hint"><b>SE DÉPLACER</b><span> ZQSD / WASD · MAJ courir · ESPACE sauter · B viser (clic droit maintenu) · E entrer/sortir · F faire le plein · G mairie · Pavé tactile : glisser avec clic pour tourner · deux doigts horizontalement pour pivoter · défilement vertical pour zoomer</span><small>{username} · {networkStatus}</small></div>
    <div id="aura-interaction-choice" className="aura-interaction-choice" role="dialog" aria-modal="true" aria-label="Choisir une interaction" style={{position:"absolute",zIndex:30,left:"50%",top:"50%",transform:"translate(-50%,-50%)",width:"min(340px, calc(100% - 32px))",padding:20,borderRadius:18,border:"1px solid #6ecbff",background:"#0b1b2bed",color:"#fff",boxShadow:"0 16px 50px #000b",display:"none",textAlign:"center"}}>
      <b style={{display:"block",fontSize:16,letterSpacing:1,marginBottom:8}}>QUE SOUHAITES-TU FAIRE ?</b>
      <p style={{fontSize:13,color:"#c4d8e8",margin:"0 0 14px"}}>Plusieurs interactions sont possibles ici. Choisis toi-même.</p>
      <button id="aura-choice-vehicle" type="button" style={{width:"100%",padding:14,marginBottom:9,border:0,borderRadius:12,background:"#087bff",color:"#fff",fontWeight:900}}>🚗 ENTRER DANS LA VOITURE</button>
      <button id="aura-choice-service" type="button" style={{width:"100%",padding:14,marginBottom:9,border:"1px solid #6ecbff",borderRadius:12,background:"#17344b",color:"#fff",fontWeight:900}}>🏛️ OUVRIR LES SERVICES</button>
      <button id="aura-choice-close" type="button" style={{padding:"9px 18px",border:0,borderRadius:10,background:"#263746",color:"#fff"}}>ANNULER</button>
    </div>
    <div className="touch-pad">
      <div id="aura-joystick" className="aura-joystick" aria-label="Joystick de déplacement"><span className="joystick-cross horizontal"/><span className="joystick-cross vertical"/><b id="aura-joystick-knob"/></div>
      <div className="touch-actions"><button id="move-sprint" aria-label="Courir">🏃</button><button id="move-jump" aria-label="Sauter">⬆</button><button id="aura-aim" aria-label="Viser">VISER</button><button id="aura-fire" aria-label="Tirer">TIRER</button><button id="aura-vehicle-toggle" aria-label="Entrer ou sortir du véhicule" style={{minWidth:116,minHeight:52,padding:"10px 14px",border:"2px solid #8bdcff",borderRadius:14,background:"#087bff",color:"#fff",fontSize:14,fontWeight:900,boxShadow:"0 4px 16px #0009",touchAction:"manipulation"}}>🚗 ENTRER</button><button id="aura-refuel-toggle" aria-label="Faire le plein">⛽ Essence</button><button id="aura-townhall-toggle" aria-label="Accéder à la mairie">🏛️ Mairie</button><button id="aura-interact-toggle" aria-label="Interagir avec le logement ou la boutique">👋 Interagir</button><button id="aura-tilt-toggle" aria-label="Activer le contrôle par inclinaison">📱 Incliner</button></div>
    </div>
    <div ref={mountRef} className="three-host" />
  </div>;
}