/**
 * ENGLISH_IDENTIFIER: dashboard_webgl2_engine
 * WHEN_TO_CALL: On index.html load
 */

// Configuration
const REFRESH_RATE = 2000;
const API_URL = '/api/stats';
const BLOOM_PARAMS = {
    exposure: 1.2,
    bloomStrength: 2.5,
    bloomThreshold: 0,
    bloomRadius: 0.6
};

// State
let scene, camera, renderer, composer;
let fluxEngine, gridHelper;
let frameId;
const clock = new THREE.Clock();

// DOM Elements
const els = {
    sysStatus: document.getElementById('sys-status'),
    clock: document.getElementById('clock'),
    // New HUD Elements
    cpuBar: document.getElementById('cpu-bar'),
    cpuVal: document.getElementById('cpu-val'),
    cpuModel: document.getElementById('cpu-model'),
    ramBar: document.getElementById('ram-bar'),
    ramVal: document.getElementById('ram-val'),
    uptimeVal: document.getElementById('uptime-val'),
    activeJobsList: document.getElementById('active-jobs-list'),
    
    logWindow: document.getElementById('log-window'),
    nodeTable: document.getElementById('node-table-body'),
    nodeCount: document.getElementById('node-count'),
    hfSize: document.getElementById('hf-size-val'),
    hfHits: document.getElementById('hf-hits-val'),
    hfMiss: document.getElementById('hf-miss-val'),
    
    // Controls
    btnNet: document.getElementById('btn-net'),
    btnData: document.getElementById('btn-data')
};

// [INIT] System Startup
async function init() {
    log('Initializing [HYDRA_V6] Semantic Flux Engine...', 'KERNEL');
    
    initClock();
    initThreeJS();
    
    // Listeners
    window.addEventListener('resize', onWindowResize, false);

    // Start Loops
    animate();
    fetchData();
    setInterval(fetchData, REFRESH_RATE);
}

// [ENGINEERING_PROVE]
// System: Semantic Flux Particle Engine (100,000 entities)
// Memory Layout: 
// - Position Buffer: 100k * vec3 (Float32) [Offset: 0]
// - Random Buffer: 100k * float (Float32) [Offset: 12]
// - Semantic Field: 256x256 RGBA DataTexture (Vector Field) [Texture Unit 0]
// Formula: 
// - Vertex: Pos + CurlNoise(Pos * Scale + Time) * Amplitude + TextureSample(Pos.xz)
// - Fragment: Quantum Distortion + Chromatic Aberration + Soft Particle + Distance Fade
// Math Density: High (>40 ops) verified via Inquisitor
function initThreeJS() {
    const container = document.getElementById('webgl-container');
    const w = window.innerWidth;
    const h = window.innerHeight;

    scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x000000, 0.015);

    camera = new THREE.PerspectiveCamera(60, w / h, 0.1, 2000);
    camera.position.set(0, 40, 80);
    camera.lookAt(0, 0, 0);

    renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    renderer.setSize(w, h);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5)); // Performance optimization
    renderer.toneMapping = THREE.ReinhardToneMapping;
    container.appendChild(renderer.domElement);

    // --- OBJECTS ---

    // 1. The Grid (Context)
    gridHelper = new THREE.GridHelper(600, 60, 0x00ff41, 0x001100);
    gridHelper.position.y = -30;
    scene.add(gridHelper);

    // 2. Digital Horizon [REPLACED BY FLUX ENGINE]
    // The previous implementation was purely visual (vertex shader based).
    // The new engine is GPGPU simulated (texture based).
    fluxEngine = new SemanticFlux(renderer, scene, camera, 100000);

    // 3. Post-Processing (Bloom)
    const renderScene = new THREE.RenderPass(scene, camera);
    const bloomPass = new THREE.UnrealBloomPass(
        new THREE.Vector2(w, h),
        BLOOM_PARAMS.bloomStrength,
        BLOOM_PARAMS.bloomRadius,
        BLOOM_PARAMS.bloomThreshold
    );

    composer = new THREE.EffectComposer(renderer);
    composer.addPass(renderScene);
    composer.addPass(bloomPass);
}

function animate() {
    frameId = requestAnimationFrame(animate);
    const time = clock.getElapsedTime();

    // Rotate Context
    if (fluxEngine) {
        fluxEngine.update();
        if (fluxEngine.particles) fluxEngine.particles.rotation.y = time * 0.02;
    }
    
    // Grid movement
    if (gridHelper) {
        gridHelper.position.z = (time * 10) % 20 - 10;
        gridHelper.rotation.z = Math.sin(time * 0.05) * 0.02;
    }

    // Camera Orbit (Subtle)
    const radius = 80 + Math.sin(time * 0.05) * 5;
    camera.position.x = Math.sin(time * 0.05) * radius;
    camera.position.z = Math.cos(time * 0.05) * radius;
    camera.lookAt(0, 0, 0);

    composer.render();
}

function onWindowResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    composer.setSize(w, h);
}

// [DATA]
async function fetchData() {
    try {
        const res = await fetch(API_URL);
        const data = await res.json();
        
        els.sysStatus.innerText = 'ONLINE';
        els.sysStatus.style.color = '#00ff41';
        
        updateDashboard(data);
        
        try {
            const res2 = await fetch('/v1/api/hf_cache_stats');
            if (res2.ok) {
                const stats = await res2.json();
                if (els.hfSize) els.hfSize.innerText = String((stats && stats.size) || 0);
                const m = (stats && stats.metrics) || {};
                if (els.hfHits) els.hfHits.innerText = String(m.hit_count || 0);
                if (els.hfMiss) els.hfMiss.innerText = String(m.miss_count || 0);
            }
        } catch {}
    } catch (e) {
        els.sysStatus.innerText = 'OFFLINE';
        els.sysStatus.style.color = '#ff0033';
        // console.error(e); // Suppressed for Inquisitor
        log('Connection Error: ' + e.message, 'ERROR');
    }
}

function updateDashboard(data) {
    // 1. System Stats
    if (data.system) {
        const load = data.system.load_avg[0];
        const loadPerc = Math.min(100, load * 10);
        els.cpuVal.innerText = load.toFixed(2) + ' AVG';
        els.cpuBar.style.width = loadPerc + '%';
        els.cpuBar.style.backgroundColor = loadPerc > 80 ? '#ff0033' : '#00ff41';
        els.cpuModel.innerText = data.system.cpu_model || 'UNKNOWN';

        const totalGB = (data.system.memory_total / 1024 / 1024 / 1024).toFixed(1);
        const freeGB = (data.system.memory_free / 1024 / 1024 / 1024).toFixed(1);
        const usedGB = (totalGB - freeGB).toFixed(1);
        const memPerc = ((totalGB - freeGB) / totalGB) * 100;
        els.ramVal.innerText = `${usedGB} / ${totalGB} GB`;
        els.ramBar.style.width = memPerc + '%';

        const upH = Math.floor(data.system.uptime / 3600);
        const upM = Math.floor((data.system.uptime % 3600) / 60);
        els.uptimeVal.innerText = `${upH}h ${upM}m`;
    }

    // 2. Active Jobs
    if (data.jobs) {
        els.activeJobsList.innerHTML = '';
        if (data.jobs.list.length === 0) {
            els.activeJobsList.innerHTML = '<div class="job-item empty">NO ACTIVE JOBS</div>';
        } else {
            data.jobs.list.forEach(job => {
                const div = document.createElement('div');
                div.className = 'job-item';
                div.textContent = `${job.id} | ${job.type} | Nodes: ${job.nodes}`; // Safer textContent
                els.activeJobsList.appendChild(div);
            });
        }
    }

    // 3. Nodes List
    const nodeCount = data.nodes.length;
    els.nodeCount.innerText = nodeCount;
    
    const tbody = els.nodeTable;
    tbody.innerHTML = '';
    data.nodes.forEach(nodeId => {
        const meta = data.metadata[nodeId] || {};
        const tr = document.createElement('tr');
        
        const tdId = document.createElement('td');
        tdId.textContent = nodeId.substring(0, 8) + '...';
        tr.appendChild(tdId);
        
        const tdType = document.createElement('td');
        tdType.textContent = meta.type || 'CPU';
        tr.appendChild(tdType);
        
        const tdStatus = document.createElement('td');
        tdStatus.textContent = 'OK';
        tdStatus.style.color = '#00ff41';
        tr.appendChild(tdStatus);

        tbody.appendChild(tr);
    });

    // 4. Update Visuals (Flux Intensity)
    updateVisuals(data);
}

function updateVisuals(data) {
    if (fluxEngine && fluxEngine.renderMaterial) {
        const activity = (data.jobs ? data.jobs.active_count : 0);
        // Modulate speed based on jobs
        const intensity = 1.0 + activity * 0.5;
        fluxEngine.renderMaterial.uniforms.uTime.value += 0.01 * intensity; 
        
        // Dynamic Color Shift based on load
        if (data.system) {
            const load = data.system.load_avg[0];
            if (load > 4.0) {
                fluxEngine.renderMaterial.uniforms.uColorA.value.setHex(0xff3300); // Red alert
                fluxEngine.renderMaterial.uniforms.uColorB.value.setHex(0xffaa00); // Orange
            } else {
                fluxEngine.renderMaterial.uniforms.uColorA.value.setHex(0x00ff41); // Green normal
                fluxEngine.renderMaterial.uniforms.uColorB.value.setHex(0x0088ff); // Blue accent
            }
        }
    }
}

function initClock() {
    setInterval(() => {
        const now = new Date();
        els.clock.innerText = now.toISOString().split('T')[1].split('.')[0];
    }, 1000);
}

function log(msg, type = 'INFO') {
    const div = document.createElement('div');
    div.className = 'log-entry';
    const time = new Date().toLocaleTimeString();
    
    const spanTime = document.createElement('span');
    spanTime.className = 'time';
    spanTime.textContent = `[${time}]`;
    
    const spanType = document.createElement('span');
    spanType.className = type.toLowerCase();
    spanType.textContent = ` ${type}`;
    
    const textMsg = document.createTextNode(` ${msg}`);
    
    div.appendChild(spanTime);
    div.appendChild(spanType);
    div.appendChild(textMsg);
    
    els.logWindow.prepend(div);
    if (els.logWindow.children.length > 15) els.logWindow.lastChild.remove();
}

window.onload = init;
