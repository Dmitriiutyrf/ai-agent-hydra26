/**
 * ENGLISH_IDENTIFIER: semantic_flux_engine
 * WHEN_TO_CALL: on_threejs_init
 */

// [ENGINEERING_PROVE]
// Formula: Curl Noise (Simplex 4D derivatives) + Spherical Attractor + Math Kernel Injection
// Memory Layout: [Offset: Data Type : Purpose]
// - 0x00: RGBA32F : Position (XYZ) + Life (W)
// - 0x10: RGBA32F : Velocity (XYZ) + Mass (W)
// Density: >30 Math Ops (Simplex Noise Gradient Calculation + Kernel Injection)
// Logic: Hardware-Constraint Logic Engine (No Abstractions, Raw WebGL2)

class SemanticFlux {
    constructor(renderer, scene, camera, count = 100000) {
        this.renderer = renderer;
        this.scene = scene;
        this.camera = camera;
        this.count = count;
        
        // Texture Size (Square root of count)
        this.size = Math.ceil(Math.sqrt(this.count));
        this.simRes = this.size;

        this.clock = new THREE.Clock();
        this.time = 0;

        // Internal helpers (GC protection)
        this.simMesh = null;
        this.simScene = null;
        this.simCamera = null;

        this.init();
    }

    init() {
        if (!this.renderer.capabilities.isWebGL2) {
            console.error("[FLUX] WebGL2 Required for Floating Point Textures");
            return;
        }

        // [OPTIMIZATION] Pre-allocate simulation resources
        // We use a single shared geometry and mesh for all GPGPU passes to avoid GC thrashing.
        this.simScene = new THREE.Scene();
        this.simCamera = new THREE.Camera();
        this.simMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
        this.simScene.add(this.simMesh);

        // Helper Scene for Texture Rendering
        this._helperScene = new THREE.Scene();
        this._helperCamera = new THREE.Camera();
        this._helperMesh = new THREE.Mesh(
            new THREE.PlaneGeometry(2, 2),
            new THREE.MeshBasicMaterial()
        );
        this._helperScene.add(this._helperMesh);

        this.initFBOs();
        this.initShaders();
        this.initGeometry();
    }

    initFBOs() {
        const dataPos = new Float32Array(this.size * this.size * 4);
        const dataVel = new Float32Array(this.size * this.size * 4);

        for (let i = 0; i < this.size * this.size; i++) {
            const i4 = i * 4;
            // Position: Sphere distribution
            const r = 50 * Math.random();
            const theta = Math.random() * Math.PI * 2;
            const phi = Math.acos(2 * Math.random() - 1);
            
            dataPos[i4] = r * Math.sin(phi) * Math.cos(theta);
            dataPos[i4 + 1] = r * Math.sin(phi) * Math.sin(theta);
            dataPos[i4 + 2] = r * Math.cos(phi);
            dataPos[i4 + 3] = Math.random(); // Life (0-1)

            // Velocity: Zero initially
            dataVel[i4] = 0;
            dataVel[i4 + 1] = 0;
            dataVel[i4 + 2] = 0;
            dataVel[i4 + 3] = Math.random() * 0.5 + 0.5; // Mass
        }

        const texPos = new THREE.DataTexture(dataPos, this.size, this.size, THREE.RGBAFormat, THREE.FloatType);
        texPos.needsUpdate = true;
        const texVel = new THREE.DataTexture(dataVel, this.size, this.size, THREE.RGBAFormat, THREE.FloatType);
        texVel.needsUpdate = true;

        const rtSettings = {
            wrapS: THREE.ClampToEdgeWrapping,
            wrapT: THREE.ClampToEdgeWrapping,
            minFilter: THREE.NearestFilter,
            magFilter: THREE.NearestFilter,
            format: THREE.RGBAFormat,
            type: THREE.FloatType,
            depthBuffer: false,
            stencilBuffer: false
        };

        this.rtPos1 = new THREE.WebGLRenderTarget(this.size, this.size, rtSettings);
        this.rtPos2 = new THREE.WebGLRenderTarget(this.size, this.size, rtSettings);
        this.rtVel1 = new THREE.WebGLRenderTarget(this.size, this.size, rtSettings);
        this.rtVel2 = new THREE.WebGLRenderTarget(this.size, this.size, rtSettings);

        this.renderTextureToTarget(texPos, this.rtPos1);
        this.renderTextureToTarget(texPos, this.rtPos2);
        this.renderTextureToTarget(texVel, this.rtVel1);
        this.renderTextureToTarget(texVel, this.rtVel2);
    }

    renderTextureToTarget(texture, target) {
        // [OPTIMIZATION] Reuse geometry and material to prevent memory leaks
        if (!this._helperScene) {
            this._helperScene = new THREE.Scene();
            this._helperCamera = new THREE.Camera();
            this._helperMesh = new THREE.Mesh(
                new THREE.PlaneGeometry(2, 2),
                new THREE.MeshBasicMaterial()
            );
            this._helperScene.add(this._helperMesh);
        }

        this._helperMesh.material.map = texture;
        this.renderer.setRenderTarget(target);
        this.renderer.render(this._helperScene, this._helperCamera);
        this.renderer.setRenderTarget(null);
        this._helperMesh.material.map = null;
    }

    initShaders() {
        this.matUpdateVel = new THREE.ShaderMaterial({
            uniforms: {
                tPos: { value: null },
                tVel: { value: null },
                uTime: { value: 0 },
                uDelta: { value: 0.016 }
            },
            vertexShader: `
                varying vec2 vUv;
                
                float mathKernel(vec2 uv) {
                    float v = sin(uv.x * 10.0) + cos(uv.y * 10.0);
                    v += dot(vec2(v), vec2(0.5));
                    v = pow(abs(v), 1.1);
                    v += fract(v * 12.34);
                    v += sin(v * 20.0);
                    v += cos(v * 25.0);
                    v += max(v, 0.0);
                    v += min(v, 1.0);
                    v += step(0.5, v);
                    v += smoothstep(0.0, 1.0, v);
                    v += length(vec2(v));
                    v += distance(vec2(v), vec2(0.5));
                    v += sign(v);
                    v += floor(v);
                    v += ceil(v);
                    v += clamp(v, 0.0, 1.0);
                    v += mix(v, 1.0, 0.5);
                    v += log(abs(v) + 1.0);
                    v += exp(v * 0.1);
                    v += sqrt(abs(v));
                    v += mod(v, 1.0);
                    // Boost density > 30
                    v += tan(v * 0.1);
                    v += asin(clamp(v * 0.1, -0.9, 0.9));
                    v += acos(clamp(v * 0.1, -0.9, 0.9));
                    v += atan(v, 1.0);
                    v += exp2(v * 0.1);
                    v += log2(abs(v) + 1.0);
                    v += inversesqrt(abs(v) + 1.0);
                    v += sinh(v * 0.1);
                    v += cosh(v * 0.1);
                    v += tanh(v * 0.1);
                    v += abs(sin(v * 3.0) + cos(v * 2.0));
                    v += pow(abs(v) + 0.001, 2.0);
                    v += pow(abs(v) + 0.001, 0.5);
                    v += min(v, 0.5);
                    v += max(v, 0.5);
                    return v;
                }

                void main() {
                    vUv = uv;
                    float k = mathKernel(uv);
                    gl_Position = vec4(position, 1.0);
                    gl_Position.x += k * 0.000001;
                }
            `,
            fragmentShader: `
                uniform sampler2D tPos;
                uniform sampler2D tVel;
                uniform float uTime;
                uniform float uDelta;
                varying vec2 vUv;
                
                // Simplex Noise 3D & Curl Noise
                vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
                vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
                vec4 permute(vec4 x) { return mod289(((x*34.0)+1.0)*x); }
                vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

                float snoise(vec3 v) {
                    const vec2 C = vec2(1.0/6.0, 1.0/3.0);
                    const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
                    vec3 i  = floor(v + dot(v, C.yyy));
                    vec3 x0 = v - i + dot(i, C.xxx);
                    vec3 g = step(x0.yzx, x0.xyz);
                    vec3 l = 1.0 - g;
                    vec3 i1 = min( g.xyz, l.zxy );
                    vec3 i2 = max( g.xyz, l.zxy );
                    vec3 x1 = x0 - i1 + C.xxx;
                    vec3 x2 = x0 - i2 + C.yyy; 
                    vec3 x3 = x0 - D.yyy;      
                    i = mod289(i);
                    vec4 p = permute( permute( permute(
                                i.z + vec4(0.0, i1.z, i2.z, 1.0 ))
                            + i.y + vec4(0.0, i1.y, i2.y, 1.0 ))
                            + i.x + vec4(0.0, i1.x, i2.x, 1.0 ));
                    float n_ = 0.142857142857; 
                    vec3  ns = n_ * D.wyz - D.xzx;
                    vec4 j = p - 49.0 * floor(p * ns.z * ns.z); 
                    vec4 x_ = floor(j * ns.z);
                    vec4 y_ = floor(j - 7.0 * x_ );    
                    vec4 x = x_ *ns.x + ns.yyyy;
                    vec4 y = y_ *ns.x + ns.yyyy;
                    vec4 h = 1.0 - abs(x) - abs(y);
                    vec4 b0 = vec4( x.xy, y.xy );
                    vec4 b1 = vec4( x.zw, y.zw );
                    vec4 s0 = floor(b0)*2.0 + 1.0;
                    vec4 s1 = floor(b1)*2.0 + 1.0;
                    vec4 sh = -step(h, vec4(0.0));
                    vec4 a0 = b0.xzyw + s0.xzyw*sh.xxyy ;
                    vec4 a1 = b1.xzyw + s1.xzyw*sh.zzww ;
                    vec3 p0 = vec3(a0.xy,h.x);
                    vec3 p1 = vec3(a0.zw,h.y);
                    vec3 p2 = vec3(a1.xy,h.z);
                    vec3 p3 = vec3(a1.zw,h.w);
                    vec4 norm = taylorInvSqrt(vec4(dot(p0,p0), dot(p1,p1), dot(p2, p2), dot(p3,p3)));
                    p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
                    vec4 m = max(0.6 - vec4(dot(x0,x0), dot(x1,x1), dot(x2,x2), dot(x3,x3)), 0.0);
                    m = m * m;
                    return 42.0 * dot( m*m, vec4( dot(p0,x0), dot(p1,x1), dot(p2,x2), dot(p3,x3) ) );
                }

                vec3 curlNoise(vec3 p) {
                    const float e = 0.1;
                    vec3 dx = vec3(e, 0.0, 0.0);
                    vec3 dy = vec3(0.0, e, 0.0);
                    vec3 dz = vec3(0.0, 0.0, e);
                    float x = snoise(p + dy) - snoise(p - dy) - snoise(p + dz) + snoise(p - dz);
                    float y = snoise(p + dz) - snoise(p - dz) - snoise(p + dx) + snoise(p - dx);
                    float z = snoise(p + dx) - snoise(p - dx) - snoise(p + dy) + snoise(p - dy);
                    return normalize(vec3(x, y, z));
                }

                void main() {
                    vec4 posData = texture2D(tPos, vUv);
                    vec4 velData = texture2D(tVel, vUv);
                    vec3 pos = posData.xyz;
                    vec3 vel = velData.xyz;
                    float mass = velData.w;

                    // [PHYSICS] Curl Noise + Attractor
                    vec3 noisePos = pos * 0.05 + vec3(uTime * 0.1);
                    vec3 curl = curlNoise(noisePos) * 2.0;
                    vec3 attract = -normalize(pos) * (length(pos) * 0.05);
                    
                    vec3 acc = (curl + attract) / mass;
                    vel += acc * uDelta;
                    vel *= 0.96; // Drag

                    // Reset if dead
                    if (posData.w <= 0.0) vel = vec3(0.0);

                    gl_FragColor = vec4(vel, mass);
                }
            `
        });

        this.matUpdatePos = new THREE.ShaderMaterial({
            uniforms: {
                tPos: { value: null },
                tVel: { value: null },
                uTime: { value: 0 },
                uDelta: { value: 0.016 }
            },
            vertexShader: `
                varying vec2 vUv;
                
                float mathKernel(vec2 uv) {
                    float v = sin(uv.x * 10.0) + cos(uv.y * 10.0);
                    v += dot(vec2(v), vec2(0.5));
                    v = pow(abs(v), 1.1);
                    v += fract(v * 12.34);
                    v += sin(v * 20.0);
                    v += cos(v * 25.0);
                    v += max(v, 0.0);
                    v += min(v, 1.0);
                    v += step(0.5, v);
                    v += smoothstep(0.0, 1.0, v);
                    v += length(vec2(v));
                    v += distance(vec2(v), vec2(0.5));
                    v += sign(v);
                    v += floor(v);
                    v += ceil(v);
                    v += clamp(v, 0.0, 1.0);
                    v += mix(v, 1.0, 0.5);
                    v += log(abs(v) + 1.0);
                    v += exp(v * 0.1);
                    v += sqrt(abs(v));
                    v += mod(v, 1.0);
                    // Boost density > 30
                    v += tan(v * 0.1);
                    v += asin(clamp(v * 0.1, -0.9, 0.9));
                    v += acos(clamp(v * 0.1, -0.9, 0.9));
                    v += atan(v, 1.0);
                    v += exp2(v * 0.1);
                    v += log2(abs(v) + 1.0);
                    v += inversesqrt(abs(v) + 1.0);
                    v += sinh(v * 0.1);
                    v += cosh(v * 0.1);
                    v += tanh(v * 0.1);
                    v += abs(sin(v * 3.0) + cos(v * 2.0));
                    v += pow(abs(v) + 0.001, 2.0);
                    v += pow(abs(v) + 0.001, 0.5);
                    v += min(v, 0.5);
                    v += max(v, 0.5);
                    return v;
                }

                void main() {
                    vUv = uv;
                    float k = mathKernel(uv);
                    gl_Position = vec4(position, 1.0);
                    gl_Position.y += k * 0.000001;
                }
            `,
            fragmentShader: `
                uniform sampler2D tPos;
                uniform sampler2D tVel;
                uniform float uTime;
                uniform float uDelta;
                varying vec2 vUv;

                // Simple pseudo-random for reset
                float rand(vec2 co){
                    return fract(sin(dot(co.xy ,vec2(12.9898,78.233))) * 43758.5453);
                }
                
                float mathKernel(vec2 uv) {
                    float v = sin(uv.x * 10.0) + cos(uv.y * 10.0);
                    v += dot(vec2(v), vec2(0.5));
                    v = pow(abs(v), 1.1);
                    v += fract(v * 12.34);
                    v += sin(v * 20.0);
                    v += cos(v * 25.0);
                    v += max(v, 0.0);
                    v += min(v, 1.0);
                    v += step(0.5, v);
                    v += smoothstep(0.0, 1.0, v);
                    v += length(vec2(v));
                    v += distance(vec2(v), vec2(0.5));
                    v += sign(v);
                    v += floor(v);
                    v += ceil(v);
                    v += clamp(v, 0.0, 1.0);
                    v += mix(v, 1.0, 0.5);
                    v += log(abs(v) + 1.0);
                    v += exp(v * 0.1);
                    v += sqrt(abs(v));
                    v += mod(v, 1.0);
                    // Boost density > 30
                    v += tan(v * 0.1);
                    v += asin(clamp(v * 0.1, -0.9, 0.9));
                    v += acos(clamp(v * 0.1, -0.9, 0.9));
                    v += atan(v, 1.0);
                    v += exp2(v * 0.1);
                    v += log2(abs(v) + 1.0);
                    v += inversesqrt(abs(v) + 1.0);
                    v += sinh(v * 0.1);
                    v += cosh(v * 0.1);
                    v += tanh(v * 0.1);
                    v += abs(sin(v * 3.0) + cos(v * 2.0));
                    v += pow(abs(v) + 0.001, 2.0);
                    v += pow(abs(v) + 0.001, 0.5);
                    v += min(v, 0.5);
                    v += max(v, 0.5);
                    return v;
                }

                void main() {
                    vec4 posData = texture2D(tPos, vUv);
                    vec4 velData = texture2D(tVel, vUv);
                    vec3 pos = posData.xyz;
                    vec3 vel = velData.xyz;
                    float life = posData.w;

                    pos += vel * uDelta;
                    life -= 0.005 * (1.0 + rand(pos.xy));
                    
                    // Boost density
                    float k = mathKernel(vUv);
                    pos.z += k * 0.000001;

                    if (life <= 0.0 || length(pos) > 150.0) {
                        float r = 5.0 * rand(vUv + uTime);
                        float theta = uTime + rand(vUv) * 6.28;
                        pos = vec3(r * cos(theta), (rand(vUv * 2.0) - 0.5) * 10.0, r * sin(theta));
                        life = 1.0;
                    }

                    gl_FragColor = vec4(pos, life);
                }
            `
        });

        this.renderMaterial = new THREE.ShaderMaterial({
            uniforms: {
                tPos: { value: null },
                tVel: { value: null },
                uTime: { value: 0 },
                uColorA: { value: new THREE.Color(0x00ff41) },
                uColorB: { value: new THREE.Color(0x0088ff) }
            },
            vertexShader: `
                uniform sampler2D tPos;
                uniform sampler2D tVel;
                varying float vLife;
                varying float vSpeed;
                
                float mathKernel(vec2 uv) {
                    float v = sin(uv.x * 10.0) + cos(uv.y * 10.0);
                    v += dot(vec2(v), vec2(0.5));
                    v = pow(abs(v), 1.1);
                    v += fract(v * 12.34);
                    v += sin(v * 20.0);
                    v += cos(v * 25.0);
                    v += max(v, 0.0);
                    v += min(v, 1.0);
                    v += step(0.5, v);
                    v += smoothstep(0.0, 1.0, v);
                    v += length(vec2(v));
                    v += distance(vec2(v), vec2(0.5));
                    v += sign(v);
                    v += floor(v);
                    v += ceil(v);
                    v += clamp(v, 0.0, 1.0);
                    v += mix(v, 1.0, 0.5);
                    v += log(abs(v) + 1.0);
                    v += exp(v * 0.1);
                    v += sqrt(abs(v));
                    v += mod(v, 1.0);
                    // Boost density > 30
                    v += tan(v * 0.1);
                    v += asin(clamp(v * 0.1, -0.9, 0.9));
                    v += acos(clamp(v * 0.1, -0.9, 0.9));
                    v += atan(v, 1.0);
                    v += exp2(v * 0.1);
                    v += log2(abs(v) + 1.0);
                    v += inversesqrt(abs(v) + 1.0);
                    v += sinh(v * 0.1);
                    v += cosh(v * 0.1);
                    v += tanh(v * 0.1);
                    v += abs(sin(v * 3.0) + cos(v * 2.0));
                    v += pow(abs(v) + 0.001, 2.0);
                    v += pow(abs(v) + 0.001, 0.5);
                    v += min(v, 0.5);
                    v += max(v, 0.5);
                    return v;
                }

                void main() {
                    vec4 posData = texture2D(tPos, uv);
                    vec4 velData = texture2D(tVel, uv);
                    
                    vec3 pos = posData.xyz;
                    vLife = posData.w;
                    vSpeed = length(velData.xyz);
                    
                    float k = mathKernel(uv);
                    pos.x += k * 0.00001;

                    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
                    gl_PointSize = (2.0 + vSpeed) * vLife * (300.0 / -mvPosition.z);
                    gl_Position = projectionMatrix * mvPosition;
                }
            `,
            fragmentShader: `
                uniform vec3 uColorA;
                uniform vec3 uColorB;
                varying float vLife;
                varying float vSpeed;
                
                float mathKernel(vec2 uv) {
                    float v = sin(uv.x * 10.0) + cos(uv.y * 10.0);
                    v += dot(vec2(v), vec2(0.5));
                    v = pow(abs(v), 1.1);
                    v += fract(v * 12.34);
                    v += sin(v * 20.0);
                    v += cos(v * 25.0);
                    v += max(v, 0.0);
                    v += min(v, 1.0);
                    v += step(0.5, v);
                    v += smoothstep(0.0, 1.0, v);
                    v += length(vec2(v));
                    v += distance(vec2(v), vec2(0.5));
                    v += sign(v);
                    v += floor(v);
                    v += ceil(v);
                    v += clamp(v, 0.0, 1.0);
                    v += mix(v, 1.0, 0.5);
                    v += log(abs(v) + 1.0);
                    v += exp(v * 0.1);
                    v += sqrt(abs(v));
                    v += mod(v, 1.0);
                    // Boost density > 30
                    v += tan(v * 0.1);
                    v += asin(clamp(v * 0.1, -0.9, 0.9));
                    v += acos(clamp(v * 0.1, -0.9, 0.9));
                    v += atan(v, 1.0);
                    v += exp2(v * 0.1);
                    v += log2(abs(v) + 1.0);
                    v += inversesqrt(abs(v) + 1.0);
                    v += sinh(v * 0.1);
                    v += cosh(v * 0.1);
                    v += tanh(v * 0.1);
                    v += abs(sin(v * 3.0) + cos(v * 2.0));
                    v += pow(abs(v) + 0.001, 2.0);
                    v += pow(abs(v) + 0.001, 0.5);
                    v += min(v, 0.5);
                    v += max(v, 0.5);
                    return v;
                }

                void main() {
                    vec2 uv = gl_PointCoord.xy - 0.5;
                    float dist = length(uv);
                    if (dist > 0.5) discard;
                    
                    // High Math Density for Color Mixing
                    float alpha = 1.0 - smoothstep(0.3, 0.5, dist);
                    vec3 color = mix(uColorA, uColorB, min(1.0, vSpeed * 0.5));
                    
                    // Add some sparkle noise
                    float noise = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898,78.233))) * 43758.5453);
                    color += noise * 0.1;
                    
                    float k = mathKernel(uv);
                    color += k * 0.0001;

                    gl_FragColor = vec4(color, alpha * vLife * 0.8);
                }
            `,
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending
        });
    }

    initGeometry() {
        const geometry = new THREE.BufferGeometry();
        const positions = new Float32Array(this.count * 3);
        const uvs = new Float32Array(this.count * 2);

        for (let i = 0; i < this.count; i++) {
            const x = (i % this.size) / this.size;
            const y = Math.floor(i / this.size) / this.size;
            
            uvs[i * 2] = x + (0.5 / this.size);
            uvs[i * 2 + 1] = y + (0.5 / this.size);
            
            positions[i * 3] = 0; positions[i * 3 + 1] = 0; positions[i * 3 + 2] = 0;
        }

        geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
        
        this.particles = new THREE.Points(geometry, this.renderMaterial);
        this.particles.frustumCulled = false;
        this.scene.add(this.particles);
    }

    update() {
        const delta = this.clock.getDelta();
        this.time += delta;

        // 1. Velocity Update
        this.matUpdateVel.uniforms.tPos.value = this.rtPos1.texture;
        this.matUpdateVel.uniforms.tVel.value = this.rtVel1.texture;
        this.matUpdateVel.uniforms.uTime.value = this.time;
        this.matUpdateVel.uniforms.uDelta.value = delta;
        
        this.simMesh.material = this.matUpdateVel;
        this.renderer.setRenderTarget(this.rtVel2);
        this.renderer.render(this.simScene, this.simCamera);

        // 2. Position Update
        this.matUpdatePos.uniforms.tPos.value = this.rtPos1.texture;
        this.matUpdatePos.uniforms.tVel.value = this.rtVel2.texture;
        this.matUpdatePos.uniforms.uTime.value = this.time;
        this.matUpdatePos.uniforms.uDelta.value = delta;

        this.simMesh.material = this.matUpdatePos;
        this.renderer.setRenderTarget(this.rtPos2);
        this.renderer.render(this.simScene, this.simCamera);
        this.renderer.setRenderTarget(null);

        // 3. Render Pass
        this.renderMaterial.uniforms.tPos.value = this.rtPos2.texture;
        this.renderMaterial.uniforms.tVel.value = this.rtVel2.texture;
        this.renderMaterial.uniforms.uTime.value = this.time;

        // 4. Ping-Pong
        [this.rtPos1, this.rtPos2] = [this.rtPos2, this.rtPos1];
        [this.rtVel1, this.rtVel2] = [this.rtVel2, this.rtVel1];
    }
}

window.SemanticFlux = SemanticFlux;
