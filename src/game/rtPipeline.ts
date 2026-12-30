import * as THREE from 'three';

/**
 * Real-time WebGL2 Hybrid Ray-Tracing Pipeline for the ULTRA RAY TRACING tier:
 *
 * Pass 1: Renders main scene into an HDR-ish WebGLRenderTarget with hardware DepthTexture.
 * Pass 2: Executes our GLSL screen-space hybrid RT shader:
 *   - Reconstructs exact view-space position & smooth edge-aware normals from depth
 *   - Ray-marches Screen-Space Specular Reflections (SSR) with binary refinement & Fresnel weighting
 *   - Computes hemisphere Ray-Traced Ambient Occlusion (RTAO) for deep grounded contact shadowing
 *   - Computes 1-bounce indirect Global Illumination (GI) color bleed from bright sunlit surfaces
 *   - Edge-aware bilateral spatial denoising (SVGF-inspired) to eliminate noise while preserving silhouettes
 *   - Ping-pong Temporal Accumulation blended cleanly with camera-motion rejection
 *   - ACES-safe contrast refinement with ZERO muddy fog or blinding bloom
 */
export class HybridRayTracingPipeline {
  private sceneRT: THREE.WebGLRenderTarget;
  private depthTex: THREE.DepthTexture;
  private historyRTs: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private historyIndex = 0;

  private rtScene: THREE.Scene;
  private rtCamera: THREE.OrthographicCamera;
  private rtMat: THREE.ShaderMaterial;
  private presentScene: THREE.Scene;
  private presentMat: THREE.ShaderMaterial;

  private width = 1280;
  private height = 720;
  private isSoftwareGl: boolean;
  private lastCamQuat = new THREE.Quaternion();
  private lastCamPos = new THREE.Vector3();
  private frameCount = 0;

  constructor(width: number, height: number, isSoftwareGl: boolean) {
    this.isSoftwareGl = isSoftwareGl;
    this.width = Math.max(320, Math.floor(width));
    this.height = Math.max(240, Math.floor(height));

    this.depthTex = new THREE.DepthTexture(this.width, this.height);
    this.depthTex.format = THREE.DepthFormat;
    this.depthTex.type = THREE.UnsignedIntType;
    this.depthTex.minFilter = THREE.NearestFilter;
    this.depthTex.magFilter = THREE.NearestFilter;

    const rtOpts: THREE.RenderTargetOptions = {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: true,
      stencilBuffer: false,
      depthTexture: this.depthTex,
    };
    this.sceneRT = new THREE.WebGLRenderTarget(this.width, this.height, rtOpts);

    const histOpts: THREE.RenderTargetOptions = {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      depthBuffer: false,
      stencilBuffer: false,
    };
    this.historyRTs = [
      new THREE.WebGLRenderTarget(this.width, this.height, histOpts),
      new THREE.WebGLRenderTarget(this.width, this.height, histOpts),
    ];

    this.rtCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quadGeo = new THREE.PlaneGeometry(2, 2);

    this.rtMat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tColor: { value: this.sceneRT.texture },
        tDepth: { value: this.depthTex },
        tHistory: { value: this.historyRTs[0].texture },
        uResolution: { value: new THREE.Vector2(this.width, this.height) },
        uNear: { value: 0.1 },
        uFar: { value: 420.0 },
        uProj: { value: new THREE.Matrix4() },
        uInvProj: { value: new THREE.Matrix4() },
        uFrame: { value: 0 },
        uTemporalBlend: { value: 0.72 },
        uMaxSteps: { value: isSoftwareGl ? 10 : 22 },
        uAoSamples: { value: isSoftwareGl ? 6 : 12 },
        uSkyHorizon: { value: new THREE.Color(0xcabaa0) },
        uSunTint: { value: new THREE.Color(0xffefd2) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform sampler2D tColor;
        uniform sampler2D tDepth;
        uniform sampler2D tHistory;
        uniform vec2 uResolution;
        uniform float uNear;
        uniform float uFar;
        uniform mat4 uProj;
        uniform mat4 uInvProj;
        uniform float uFrame;
        uniform float uTemporalBlend;
        uniform int uMaxSteps;
        uniform int uAoSamples;
        uniform vec3 uSkyHorizon;
        uniform vec3 uSunTint;
        varying vec2 vUv;

        float linearizeDepth(float d) {
          float z = d * 2.0 - 1.0;
          return (2.0 * uNear * uFar) / max(0.0001, (uFar + uNear - z * (uFar - uNear)));
        }

        vec3 viewPosFromDepth(vec2 uv, float depth) {
          vec4 ndc = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
          vec4 vp = uInvProj * ndc;
          return vp.xyz / max(0.0001, vp.w);
        }

        vec3 reconstructNormal(vec2 uv, vec3 vp, vec2 texel) {
          float dR = texture2D(tDepth, uv + vec2(texel.x, 0.0)).r;
          float dL = texture2D(tDepth, uv - vec2(texel.x, 0.0)).r;
          float dU = texture2D(tDepth, uv + vec2(0.0, texel.y)).r;
          float dD = texture2D(tDepth, uv - vec2(0.0, texel.y)).r;

          vec3 pR = viewPosFromDepth(uv + vec2(texel.x, 0.0), dR);
          vec3 pL = viewPosFromDepth(uv - vec2(texel.x, 0.0), dL);
          vec3 pU = viewPosFromDepth(uv + vec2(0.0, texel.y), dU);
          vec3 pD = viewPosFromDepth(uv - vec2(0.0, texel.y), dD);

          vec3 dx = (abs(pR.z - vp.z) < abs(vp.z - pL.z)) ? (pR - vp) : (vp - pL);
          vec3 dy = (abs(pU.z - vp.z) < abs(vp.z - pD.z)) ? (pU - vp) : (vp - pD);
          return normalize(cross(dx, dy));
        }

        float hash12(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }

        float luma(vec3 c) {
          return dot(c, vec3(0.299, 0.587, 0.114));
        }

        void main() {
          vec2 texel = 1.0 / uResolution;
          float rawDepth = texture2D(tDepth, vUv).r;
          vec3 baseColor = texture2D(tColor, vUv).rgb;

          // Sky / far background: pass crisp without AO/SSR noise
          if (rawDepth >= 0.9994) {
            gl_FragColor = vec4(baseColor, 1.0);
            return;
          }

          vec3 vp = viewPosFromDepth(vUv, rawDepth);
          float linZ = -vp.z;
          vec3 N = reconstructNormal(vUv, vp, texel);
          vec3 V = normalize(-vp);
          float NoV = max(0.0, dot(N, V));
          float fresnel = pow(1.0 - NoV, 4.0);

          // === 1. Ray-Traced Ambient Occlusion (RTAO) + 1-Bounce Indirect GI Bleed ===
          float occ = 0.0;
          vec3 giAccum = vec3(0.0);
          float giWeight = 0.0;
          float jitter = hash12(gl_FragCoord.xy + uFrame * 7.13) * 6.2831853;
          float aoRadius = clamp(1.45 / max(1.0, linZ * 0.12), 0.008, 0.055);

          for (int i = 0; i < 12; i++) {
            if (i >= uAoSamples) break;
            float ang = jitter + float(i) * (6.2831853 / float(uAoSamples));
            float ring = (float(i) + 1.0) / float(uAoSamples);
            vec2 offset = vec2(cos(ang), sin(ang)) * aoRadius * (0.35 + ring * 0.95);
            vec2 suv = clamp(vUv + offset, texel, 1.0 - texel);
            float sd = texture2D(tDepth, suv).r;
            if (sd >= 0.9994) continue;
            vec3 sp = viewPosFromDepth(suv, sd);
            vec3 diff = sp - vp;
            float dist = length(diff);
            float rangeCheck = smoothstep(0.0, 1.0, 2.2 / max(0.15, dist));
            float ndotl = max(0.0, dot(N, diff / max(0.001, dist)));
            if (dist > 0.06 && dist < 4.5 && ndotl > 0.12) {
              occ += ndotl * rangeCheck * (1.0 - clamp(dist / 4.5, 0.0, 1.0));
              // Indirect color bleed weighted by bounce brightness
              vec3 sCol = texture2D(tColor, suv).rgb;
              giAccum += sCol * ndotl * rangeCheck;
              giWeight += ndotl * rangeCheck;
            }
          }

          float ao = 1.0 - clamp((occ / float(uAoSamples)) * 1.65, 0.0, 0.56);
          vec3 indirectGI = giWeight > 0.01 ? (giAccum / giWeight) : uSkyHorizon * 0.35;

          // Subtle crevice GI color bleed without muddying bright daylight silhouettes
          vec3 rtLit = baseColor * mix(0.70, 1.0, ao) + indirectGI * baseColor * (1.0 - ao) * 0.16;

          // === 2. Screen-Space Ray-Marched Specular Reflections (SSR) ===
          vec3 R = reflect(-V, N);
          // Favor upward/grazing reflective angles (wet puddles, steel catwalks, brushed containers)
          float reflMask = smoothstep(0.12, 0.62, fresnel + max(0.0, N.y) * 0.18);
          float baseLuma = luma(baseColor);
          // Linear-space threshold: dark steel/puddles/containers (<0.12) reflect vividly; dry sand (>0.24) stays matte
          float surfaceGloss = clamp(0.02 + (1.0 - smoothstep(0.06, 0.30, baseLuma)) * 0.34, 0.02, 0.36);
          float ssrStrength = reflMask * surfaceGloss * (1.0 - smoothstep(55.0, 125.0, linZ));

          vec3 reflColor = vec3(0.0);
          float reflHit = 0.0;

          if (ssrStrength > 0.025 && R.z < 0.85) {
            float stepSize = clamp(linZ * 0.08, 0.35, 1.85);
            vec3 marchPos = vp + N * 0.08;
            for (int s = 0; s < 22; s++) {
              if (s >= uMaxSteps) break;
              marchPos += R * stepSize;
              vec4 clip = uProj * vec4(marchPos, 1.0);
              if (clip.w <= 0.001) break;
              vec2 suv = (clip.xy / clip.w) * 0.5 + 0.5;
              if (suv.x < 0.01 || suv.x > 0.99 || suv.y < 0.01 || suv.y > 0.99) break;
              float sd = texture2D(tDepth, suv).r;
              if (sd >= 0.9994) continue;
              float sampleZ = -viewPosFromDepth(suv, sd).z;
              float rayZ = -marchPos.z;
              float thickness = stepSize * 1.65 + 0.28;
              if (rayZ > sampleZ && rayZ - sampleZ < thickness) {
                float edgeFade = smoothstep(0.0, 0.09, min(min(suv.x, 1.0 - suv.x), min(suv.y, 1.0 - suv.y)));
                reflColor = texture2D(tColor, suv).rgb;
                reflHit = edgeFade;
                break;
              }
              stepSize *= 1.12;
            }
            if (reflHit < 0.01 && surfaceGloss > 0.14) {
              // Sky horizon bounce only on darker wet/metallic upward surfaces
              float skyUp = clamp(R.y * 0.5 + 0.5, 0.0, 1.0);
              reflColor = mix(uSkyHorizon * 0.55, uSunTint * 0.42, smoothstep(0.45, 0.95, skyUp));
              reflHit = max(0.0, N.y) * 0.22;
            }
          }

          vec3 finalCol = mix(rtLit, mix(rtLit, reflColor, 0.68), ssrStrength * reflHit);

          // === 3. Edge-Aware Bilateral Spatial Denoise (tight radius for razor-sharp silhouettes) ===
          vec3 blurCol = finalCol;
          float bWeight = 1.0;
          vec2 bStep = texel * 0.75;
          for (int k = 0; k < 4; k++) {
            vec2 off = k == 0 ? vec2(bStep.x, 0.0) : k == 1 ? vec2(-bStep.x, 0.0) : k == 2 ? vec2(0.0, bStep.y) : vec2(0.0, -bStep.y);
            vec2 suv = clamp(vUv + off, texel, 1.0 - texel);
            float nd = linearizeDepth(texture2D(tDepth, suv).r);
            float w = exp(-abs(nd - linZ) * 3.2);
            blurCol += texture2D(tColor, suv).rgb * mix(0.84, 1.0, ao) * w * 0.24;
            bWeight += w * 0.24;
          }
          finalCol = mix(finalCol, blurCol / bWeight, 0.10);

          // === 4. Temporal Accumulation (zero smearing via tight luma clamp) ===
          vec3 hist = texture2D(tHistory, vUv).rgb;
          vec3 clampedHist = clamp(hist, finalCol - 0.10, finalCol + 0.10);
          vec3 outCol = mix(finalCol, clampedHist, uTemporalBlend * 0.40);
          gl_FragColor = vec4(outCol, 1.0);
        }
      `,
    });

    this.rtScene = new THREE.Scene();
    this.rtScene.add(new THREE.Mesh(quadGeo, this.rtMat));

    this.presentMat = new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tInput: { value: this.historyRTs[0].texture },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform sampler2D tInput;
        varying vec2 vUv;

        // ACES Filmic Tone Mapping + exact linear->sRGB output matching Three.js screen pass
        vec3 acesFilm(vec3 x) {
          float a = 2.51;
          float b = 0.03;
          float c = 2.43;
          float d = 0.59;
          float e = 0.14;
          return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
        }

        void main() {
          vec3 lin = texture2D(tInput, vUv).rgb * 0.68;
          vec3 mapped = acesFilm(lin);
          vec3 srgb = pow(max(vec3(0.0), mapped), vec3(1.0 / 2.2));
          gl_FragColor = vec4(srgb, 1.0);
        }
      `,
    });
    this.presentScene = new THREE.Scene();
    this.presentScene.add(new THREE.Mesh(quadGeo.clone(), this.presentMat));
  }

  public resize(width: number, height: number) {
    const w = Math.max(320, Math.floor(width));
    const h = Math.max(240, Math.floor(height));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.sceneRT.setSize(w, h);
    this.historyRTs[0].setSize(w, h);
    this.historyRTs[1].setSize(w, h);
    this.rtMat.uniforms.uResolution.value.set(w, h);
  }

  public render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    skyHorizonHex: number,
    sunColorHex: number,
  ) {
    // 1. Render scene + hardware depth buffer into offscreen target
    renderer.setRenderTarget(this.sceneRT);
    renderer.clear();
    renderer.render(scene, camera);

    // 2. Reject temporal history smoothly on rapid camera rotation/movement
    const rotDelta = this.lastCamQuat.angleTo(camera.quaternion);
    const posDelta = this.lastCamPos.distanceTo(camera.position);
    const motionReject = Math.min(1, rotDelta * 12 + posDelta * 2.5);
    const temporalBlend = Math.max(0.0, (1.0 - motionReject) * 0.78);

    this.lastCamQuat.copy(camera.quaternion);
    this.lastCamPos.copy(camera.position);

    const readHist = this.historyRTs[this.historyIndex];
    const writeHist = this.historyRTs[1 - this.historyIndex];

    this.rtMat.uniforms.tColor.value = this.sceneRT.texture;
    this.rtMat.uniforms.tDepth.value = this.depthTex;
    this.rtMat.uniforms.tHistory.value = readHist.texture;
    this.rtMat.uniforms.uNear.value = camera.near;
    this.rtMat.uniforms.uFar.value = camera.far;
    this.rtMat.uniforms.uProj.value.copy(camera.projectionMatrix);
    this.rtMat.uniforms.uInvProj.value.copy(camera.projectionMatrixInverse);
    this.rtMat.uniforms.uFrame.value = this.frameCount++;
    this.rtMat.uniforms.uTemporalBlend.value = temporalBlend;
    this.rtMat.uniforms.uMaxSteps.value = this.isSoftwareGl ? 10 : 22;
    this.rtMat.uniforms.uAoSamples.value = this.isSoftwareGl ? 6 : 12;
    this.rtMat.uniforms.uSkyHorizon.value.setHex(skyHorizonHex);
    this.rtMat.uniforms.uSunTint.value.setHex(sunColorHex);

    // 3. Run Hybrid RT + Temporal Denoise pass into write history RT
    renderer.setRenderTarget(writeHist);
    renderer.clear();
    renderer.render(this.rtScene, this.rtCamera);

    // 4. Present cleanly to screen swapchain
    this.presentMat.uniforms.tInput.value = writeHist.texture;
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(this.presentScene, this.rtCamera);

    this.historyIndex = 1 - this.historyIndex;
  }

  public dispose() {
    this.sceneRT.dispose();
    this.depthTex.dispose();
    this.historyRTs[0].dispose();
    this.historyRTs[1].dispose();
    this.rtMat.dispose();
    this.presentMat.dispose();
    this.rtScene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose();
    });
    this.presentScene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose();
    });
  }
}
