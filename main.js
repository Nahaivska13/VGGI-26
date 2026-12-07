'use strict';

let gl;                         // The webgl context.
let surface;                    // A surface model
let shProgram;                  // A shader program
let spaceball;                  // A TrackballRotator object
let nU = 30;
let nV = 30;

let lightAngle = 0;             // current angle of the light on its circle
let lightOn = true;             // is the light moving?
let lastTime = performance.now();

// ---- CGW: scaling of texture coordinates around a point ----
let texCenter = [0.5, 0.5];     // user specified point in (u,v) space, both in [0,1]
let texScale = 1.0;             // scale factor
const STEP = 0.02;              // step of the point per key press

// Default texture set (three maps of one material, from the Control task)
const textureSets = {
    set1: {
        diffuse:  "./textures/diffuse.png",
        specular: "./textures/specular.png",
        normal:   "./textures/normal.png"
    },
};

function deg2rad(angle) {
    return angle * Math.PI / 180;
}

function ShaderProgram(name, program) {
    this.name = name;
    this.prog = program;
    this.Use = function () { gl.useProgram(this.prog); }
}

function draw() {
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    let projection = m4.perspective(Math.PI / 8, 1, 8, 12);
    let modelView = spaceball.getViewMatrix();

    let rotateToPointZero = m4.axisRotation([0.707, 0.707, 0], 0.7);
    let translateToPointZero = m4.translation(0, 0, -10);

    let matAccum0 = m4.multiply(rotateToPointZero, modelView);
    let matAccum1 = m4.multiply(translateToPointZero, matAccum0);   // ModelView
    let modelViewProjection = m4.multiply(projection, matAccum1);

    gl.uniformMatrix4fv(shProgram.iModelViewProjectionMatrix, false, modelViewProjection);
    gl.uniformMatrix4fv(shProgram.iModelViewMatrix, false, matAccum1);

    // ModelView contains only rotation + translation => normalMatrix = upper-left 3x3
    const m = matAccum1;
    gl.uniformMatrix3fv(shProgram.iNormalMatrix, false,
        [m[0], m[1], m[2],  m[4], m[5], m[6],  m[8], m[9], m[10]]);

    // light moves along a circle; its coordinates are multiplied by ModelView
    const lx = 2.5 * Math.cos(lightAngle), ly = 2.5 * Math.sin(lightAngle), lz = 2.0;
    const lightEye = [
        m[0]*lx + m[4]*ly + m[8]*lz  + m[12],
        m[1]*lx + m[5]*ly + m[9]*lz  + m[13],
        m[2]*lx + m[6]*ly + m[10]*lz + m[14],
    ];
    gl.uniform3fv(shProgram.iLightPos, lightEye);

    // CGW: parameters of the texture coordinate scaling
    gl.uniform2fv(shProgram.iTexCenter, texCenter);
    gl.uniform1f(shProgram.iTexScale, texScale);

    surface.Draw();
}

function animate() {
    const now = performance.now();
    if (lightOn) lightAngle += (now - lastTime) * 0.001;
    lastTime = now;
    draw();
    requestAnimationFrame(animate);
}

// ---------------------------------------------------------------
// Variant 15: conical surface, directrix = Cartesian folium
// ---------------------------------------------------------------

// Cartesian folium x^3 + y^3 = 3axy, loop part: theta in [0, PI/2]
function folium(theta, a = 1) {
    const s = Math.sin(theta), c = Math.cos(theta);
    const r = 3 * a * s * c / (s ** 3 + c ** 3);
    return [r * c, r * s];
}

// Cone: apex V = (0, 0, h), directrix C(u) = (x(u), y(u), 0)
// P(u, v) = V + v * (C(u) - V),  u in [0, PI/2], v in [0, 1]
function conePoint(u, v, h = 2) {
    const [x, y] = folium(u);
    return [v * x - 0.75, v * y - 0.75, h * (1 - v) - 1];
}

// Unit tangent dP/du. dP/du = v * C'(u), so the direction does not depend on v
// (this also keeps it well defined at the apex, where v = 0).
function coneTangent(u) {
    const uMax = Math.PI / 2, e = 1e-4;
    const [x1, y1] = folium(Math.min(u + e, uMax));
    const [x0, y0] = folium(Math.max(u - e, 0));
    const dx = x1 - x0, dy = y1 - y0;
    const l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l, 0];
}

function CreateSurfaceData() {
    const uMax = Math.PI / 2;
    const positions = [], tangents = [], texcoords = [], indices = [];

    for (let i = 0; i <= nU; i++) {
        const u = uMax * i / nU;
        const T = coneTangent(u);
        for (let j = 0; j <= nV; j++) {
            const v = j / nV;
            positions.push(...conePoint(u, v));
            tangents.push(...T);
            texcoords.push(i / nU, v);      // texture coordinates = normalized (u, v)
        }
    }

    for (let i = 0; i < nU; i++) {
        for (let j = 0; j < nV; j++) {
            const a = i * (nV + 1) + j;
            const b = a + 1;
            const c = a + (nV + 1);
            const d = c + 1;
            indices.push(a, b, c,  b, d, c);
        }
    }

    const normals = angleWeightedNormals(positions, indices);
    return { positions, normals, tangents, texcoords, indices };
}

function rebuildSurface() {
    const d = CreateSurfaceData();
    surface.BufferData(d.positions, d.normals, d.tangents, d.texcoords, d.indices);
}

// ---------------------------------------------------------------
// Texture helpers
// ---------------------------------------------------------------

function updateSingleTexture(type, url) {
    if (type === 'diffuse') {
        if (surface.idTextureDiffuse !== -1) gl.deleteTexture(surface.idTextureDiffuse);
        surface.idTextureDiffuse = LoadTexture(url);
    } else if (type === 'specular') {
        if (surface.idTextureSpecular !== -1) gl.deleteTexture(surface.idTextureSpecular);
        surface.idTextureSpecular = LoadTexture(url);
    } else if (type === 'normal') {
        if (surface.idTextureNormal !== -1) gl.deleteTexture(surface.idTextureNormal);
        surface.idTextureNormal = LoadTexture(url);
    }
}

function applyTextureSet(setName) {
    const set = textureSets[setName];
    if (!set) return;
    updateSingleTexture('diffuse', set.diffuse);
    updateSingleTexture('specular', set.specular);
    updateSingleTexture('normal', set.normal);
}

function initGL() {
    let prog = createProgram(gl, vertexShaderSource, fragmentShaderSource);

    shProgram = new ShaderProgram('Phong', prog);
    shProgram.Use();

    shProgram.iAttribVertex              = gl.getAttribLocation(prog, "vertex");
    shProgram.iAttribNormal              = gl.getAttribLocation(prog, "normal");
    shProgram.iAttribTangent             = gl.getAttribLocation(prog, "tangent");
    shProgram.iAttribTexCoord            = gl.getAttribLocation(prog, "tex");
    shProgram.iModelViewProjectionMatrix = gl.getUniformLocation(prog, "ModelViewProjectionMatrix");
    shProgram.iModelViewMatrix           = gl.getUniformLocation(prog, "ModelViewMatrix");
    shProgram.iNormalMatrix              = gl.getUniformLocation(prog, "NormalMatrix");
    shProgram.iLightPos                  = gl.getUniformLocation(prog, "lightPos");
    shProgram.iTexCenter                 = gl.getUniformLocation(prog, "uTexCenter");
    shProgram.iTexScale                  = gl.getUniformLocation(prog, "uTexScale");

    gl.uniform1i(gl.getUniformLocation(prog, "iTMU0"), 0);
    gl.uniform1i(gl.getUniformLocation(prog, "iTMU1"), 1);
    gl.uniform1i(gl.getUniformLocation(prog, "iTMU2"), 2);

    surface = new Model('Surface');
    rebuildSurface();

    applyTextureSet("set1");

    gl.enable(gl.DEPTH_TEST);
}

function createProgram(gl, vShader, fShader) {
    let vsh = gl.createShader(gl.VERTEX_SHADER);
    gl.shaderSource(vsh, vShader);
    gl.compileShader(vsh);
    if (!gl.getShaderParameter(vsh, gl.COMPILE_STATUS)) {
        throw new Error("Error in vertex shader:  " + gl.getShaderInfoLog(vsh));
    }
    let fsh = gl.createShader(gl.FRAGMENT_SHADER);
    gl.shaderSource(fsh, fShader);
    gl.compileShader(fsh);
    if (!gl.getShaderParameter(fsh, gl.COMPILE_STATUS)) {
        throw new Error("Error in fragment shader:  " + gl.getShaderInfoLog(fsh));
    }
    let prog = gl.createProgram();
    gl.attachShader(prog, vsh);
    gl.attachShader(prog, fsh);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        throw new Error("Link error in program:  " + gl.getProgramInfoLog(prog));
    }
    return prog;
}

// ---------------------------------------------------------------
// UI
// ---------------------------------------------------------------

function showTexParams() {
    document.getElementById("valueCu").textContent = texCenter[0].toFixed(2);
    document.getElementById("valueCv").textContent = texCenter[1].toFixed(2);
    document.getElementById("valueScale").textContent = texScale.toFixed(2);
    document.getElementById("sliderScale").value = texScale;
}

// move the scaling point along u (du) and v (dv), keeping it inside [0,1]
function moveTexCenter(du, dv) {
    texCenter[0] = Math.min(1, Math.max(0, texCenter[0] + du));
    texCenter[1] = Math.min(1, Math.max(0, texCenter[1] + dv));
    showTexParams();
}

function initUI() {
    const $ = id => document.getElementById(id);

    // ---- CGW: scale slider, keyboard and on-screen keys ----
    $("sliderScale").oninput = e => { texScale = +e.target.value; showTexParams(); };

    window.addEventListener("keydown", e => {
        switch (e.key.toLowerCase()) {
            case "a": moveTexCenter(-STEP, 0); break;
            case "d": moveTexCenter( STEP, 0); break;
            case "w": moveTexCenter(0,  STEP); break;
            case "s": moveTexCenter(0, -STEP); break;
            default: return;
        }
        e.preventDefault();
    });
    $("keyA").onclick = () => moveTexCenter(-STEP, 0);
    $("keyD").onclick = () => moveTexCenter( STEP, 0);
    $("keyW").onclick = () => moveTexCenter(0,  STEP);
    $("keyS").onclick = () => moveTexCenter(0, -STEP);

    $("btnResetTex").onclick = () => {
        texCenter = [0.5, 0.5];
        texScale = 1.0;
        showTexParams();
    };
    showTexParams();

    // ---- mesh density ----
    $("sliderU").oninput = e => { nU = +e.target.value; $("valueU").textContent = nU; rebuildSurface(); };
    $("sliderV").oninput = e => { nV = +e.target.value; $("valueV").textContent = nV; rebuildSurface(); };

    // ---- replace one of the three textures with a user file ----
    const bindFileInput = (inputId, nameId, texType) => {
        $(inputId).onchange = e => {
            const file = e.target.files[0];
            if (file) {
                updateSingleTexture(texType, URL.createObjectURL(file));
                $(nameId).textContent = file.name;
            }
        };
    };
    bindFileInput("fileDiffuse",  "nameDiffuse",  "diffuse");
    bindFileInput("fileSpecular", "nameSpecular", "specular");
    bindFileInput("fileNormal",   "nameNormal",   "normal");

    $("btnReset").onclick = () => {
        applyTextureSet("set1");
        $("nameDiffuse").textContent  = textureSets.set1.diffuse.replace("./", "");
        $("nameSpecular").textContent = textureSets.set1.specular.replace("./", "");
        $("nameNormal").textContent   = textureSets.set1.normal.replace("./", "");
        ["fileDiffuse", "fileSpecular", "fileNormal"].forEach(id => $(id).value = "");
    };

    // ---- pause / resume light ----
    $("btnLight").onclick = e => {
        lightOn = !lightOn;
        e.target.textContent = lightOn ? "Зупинити рух світла" : "Запустити рух світла";
    };
}

function init() {
    let canvas;
    try {
        canvas = document.getElementById("webglcanvas");
        gl = canvas.getContext("webgl");
        if (!gl) {
            throw "Browser does not support WebGL";
        }
    }
    catch (e) {
        document.getElementById("canvas-holder").innerHTML =
            "<p>Sorry, could not get a WebGL graphics context.</p>";
        return;
    }
    try {
        initGL();
    }
    catch (e) {
        document.getElementById("canvas-holder").innerHTML =
            "<p>Sorry, could not initialize the WebGL graphics context: " + e + "</p>";
        return;
    }

    spaceball = new TrackballRotator(canvas, draw, 0);

    initUI();
    animate();
}