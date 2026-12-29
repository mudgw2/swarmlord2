import * as THREE from "../assets/vendor/three/0.170.0/build/three.module.js";

export function createWorldEnvironment({
    scene,
    ambientFillLight,
    hemisphereLight,
    sunlight,
    waterMaterial,
    waterMesh,
    treeWindUniforms
}) {
    const moonlight = new THREE.DirectionalLight(0x91a9d4, 0);
    moonlight.position.set(25, 40, -25);
    scene.add(moonlight);

    const foamGeometry = new THREE.RingGeometry(8.82, 9.35, 72);
    foamGeometry.rotateX(-Math.PI / 2);
    const foam = new THREE.Mesh(
        foamGeometry,
        new THREE.MeshBasicMaterial({
            color: 0xc2d5c8,
            transparent: true,
            opacity: 0.18,
            depthWrite: false,
            side: THREE.DoubleSide
        })
    );
    if (waterMesh) {
        foam.position.set(waterMesh.position.x, waterMesh.position.y + 0.035, waterMesh.position.z);
        scene.add(foam);
    }

    const waterUniforms = {
        uTime: { value: 0 },
        uSkyColor: { value: new THREE.Color(0x91a9bb) },
        uPlayerUv: { value: new THREE.Vector2(-2, -2) },
        uRippleStrength: { value: 0 },
        uWindStrength: { value: 0.5 }
    };
    const previousCompile = waterMaterial.onBeforeCompile;
    waterMaterial.onBeforeCompile = shader => {
        if (previousCompile) previousCompile(shader);
        Object.assign(shader.uniforms, waterUniforms);
        shader.vertexShader = shader.vertexShader.replace(
            "#include <common>",
            "#include <common>\nuniform float uTime;\nuniform vec3 uSkyColor;\nuniform vec2 uPlayerUv;\nuniform float uRippleStrength;\nuniform float uWindStrength;\nvarying vec3 vWaterLocalPosition;"
        );
        shader.vertexShader = shader.vertexShader.replace(
            "#include <begin_vertex>",
            "#include <begin_vertex>\nvWaterLocalPosition = position;\nfloat waterWaveA = sin(position.x * 0.16 + position.z * 0.09 + uTime * 0.42);\nfloat waterWaveB = cos(position.z * 0.23 - position.x * 0.07 - uTime * 0.3);\nfloat waterRipple = sin((position.x + position.z) * 0.18 + uTime * 0.56);\ntransformed.y += (waterWaveA * 0.012 + waterWaveB * 0.007 + waterRipple * 0.0025) * (0.35 + uWindStrength * 0.75);"
        );
        shader.fragmentShader = shader.fragmentShader.replace(
            "#include <common>",
            "#include <common>\nuniform float uTime;\nuniform vec3 uSkyColor;\nuniform vec2 uPlayerUv;\nuniform float uRippleStrength;\nuniform float uWindStrength;\nvarying vec3 vWaterLocalPosition;"
        );
        shader.fragmentShader = shader.fragmentShader.replace(
            "#include <color_fragment>",
            `#include <color_fragment>
            vec3 waterReflection = mix(uSkyColor * 0.72, vec3(0.78, 0.86, 0.91), 0.22);
            diffuseColor.rgb = mix(diffuseColor.rgb, waterReflection, 0.28);
            vec2 waterPlayerLocal = (uPlayerUv - 0.5) * 17.6;
            float rippleDistance = length(vWaterLocalPosition.xz - waterPlayerLocal);
            float rippleEnvelope = exp(-rippleDistance * 0.34) * uRippleStrength;
            float rippleLines = pow(0.5 + 0.5 * sin(rippleDistance * 5.8 - uTime * 5.2), 12.0);
            float windGlint = pow(0.5 + 0.5 * sin(vWaterLocalPosition.x * 2.1 + vWaterLocalPosition.z * 1.55 + uTime * 0.9), 12.0);
            diffuseColor.rgb += vec3(0.24, 0.31, 0.34) * rippleLines * rippleEnvelope * 0.9;
            diffuseColor.rgb += vec3(0.16, 0.2, 0.22) * windGlint * (0.035 + uWindStrength * 0.055);
            diffuseColor.rgb *= 0.985 + 0.015 * sin(uTime * 1.1 + gl_FragCoord.x * 0.009);` 
        );
        waterMaterial.userData.waterShader = shader;
    };
    waterMaterial.customProgramCacheKey = () => "swarmlord-water-reflections-ripples-v4";

    const particleCount = 420;
    const particlePositions = new Float32Array(particleCount * 3);
    const particlePhases = new Float32Array(particleCount);
    for (let i = 0; i < particleCount; i++) {
        particlePositions[i * 3] = (Math.random() - 0.5) * 80;
        particlePositions[i * 3 + 1] = Math.random() * 18;
        particlePositions[i * 3 + 2] = (Math.random() - 0.5) * 80;
        particlePhases[i] = Math.random() * Math.PI * 2;
    }
    const particleGeometry = new THREE.BufferGeometry();
    particleGeometry.setAttribute("position", new THREE.BufferAttribute(particlePositions, 3));
    const particleCanvas = document.createElement("canvas");
    particleCanvas.width = particleCanvas.height = 32;
    const context = particleCanvas.getContext("2d");
    const gradient = context.createRadialGradient(16, 16, 1, 16, 16, 15);
    gradient.addColorStop(0, "rgba(255,244,205,0.85)");
    gradient.addColorStop(0.35, "rgba(220,232,190,0.35)");
    gradient.addColorStop(1, "rgba(220,232,190,0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 32, 32);
    const particleTexture = new THREE.CanvasTexture(particleCanvas);
    const particles = new THREE.Points(
        particleGeometry,
        new THREE.PointsMaterial({
            color: 0xdde6c7,
            size: 0.62,
            map: particleTexture,
            transparent: true,
            opacity: 0.34,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            sizeAttenuation: true
        })
    );
    particles.frustumCulled = false;
    scene.add(particles);

    const dayColor = new THREE.Color(0x91a9bb);
    const duskColor = new THREE.Color(0x9a705c);
    const nightColor = new THREE.Color(0x101a31);
    const currentSky = new THREE.Color();
    const currentFog = new THREE.Color();
    const sunDirection = new THREE.Vector3();
    const warmHemisphereColor = new THREE.Color(0xffe2c1);
    const daytimeGroundColor = new THREE.Color(0x4c4935);
    let particleTimer = 0;

    function update(delta, elapsed, playerPosition, playerMoving = false) {
        // A complete day lasts eight real-time minutes; start in late morning.
        const dayPhase = (0.36 + elapsed / 480) % 1;
        const angle = (dayPhase - 0.25) * Math.PI * 2;
        const elevation = Math.sin(angle);
        const daylight = THREE.MathUtils.smoothstep(elevation, -0.18, 0.22);
        const dusk = 1 - Math.min(1, Math.abs(elevation) * 3.2);
        sunDirection.set(Math.cos(angle), Math.max(-0.15, elevation), 0.28).normalize();

        sunlight.position.set(
            playerPosition.x - sunDirection.x * 90,
            playerPosition.y + Math.max(12, sunDirection.y * 100),
            playerPosition.z - sunDirection.z * 90
        );
        sunlight.target.position.copy(playerPosition);
        moonlight.position.set(
            playerPosition.x + sunDirection.x * 85,
            playerPosition.y + 55,
            playerPosition.z + sunDirection.z * 85
        );
        sunlight.intensity = 0.08 + daylight * 2.05;
        moonlight.intensity = (1 - daylight) * 0.42;
        ambientFillLight.intensity = 0.035 + daylight * 0.32;
        hemisphereLight.intensity = 0.12 + daylight * 1.42;
        hemisphereLight.color.set(0x9fb5d0).lerp(warmHemisphereColor, daylight * 0.42);
        hemisphereLight.groundColor.set(0x252b38).lerp(daytimeGroundColor, daylight * 0.55);

        currentSky.copy(nightColor).lerp(dayColor, daylight);
        currentSky.lerp(duskColor, dusk * 0.34);
        currentFog.copy(currentSky).multiplyScalar(0.78);
        scene.background.copy(currentSky);
        if (scene.fog) scene.fog.color.copy(currentFog);

        const windStrength = 0.48 + 0.34 * Math.sin(elapsed * 0.21) + 0.18 * Math.sin(elapsed * 0.47 + 1.3);
        const shader = waterMaterial.userData.waterShader;
        if (shader) shader.uniforms.uTime.value = elapsed;
        waterUniforms.uSkyColor.value.copy(currentSky);
        waterUniforms.uWindStrength.value = windStrength;
        const localX = playerPosition.x - (waterMesh ? waterMesh.position.x : 0);
        const localZ = playerPosition.z - (waterMesh ? waterMesh.position.z : 0);
        const playerDistance = Math.hypot(localX, localZ);
        const insideWater = waterMesh && playerDistance < 8.8;
        const targetRipple = insideWater && playerMoving ? 1 : 0;
        waterUniforms.uRippleStrength.value += (targetRipple - waterUniforms.uRippleStrength.value) * Math.min(1, delta * (targetRipple ? 9 : 2.2));
        waterUniforms.uPlayerUv.value.set(0.5 + localX / 17.6, 0.5 + localZ / 17.6);
        if (treeWindUniforms) treeWindUniforms.uWindTime.value = elapsed;
        if (foam) foam.material.opacity = 0.13 + Math.sin(elapsed * 1.4) * 0.035;

        particleTimer += delta;
        if (particleTimer >= 0.12) {
            particleTimer = 0;
            for (let i = 0; i < particleCount; i++) {
                const offset = i * 3;
                particlePositions[offset] = playerPosition.x + Math.sin(elapsed * 0.12 + particlePhases[i]) * 24 + (Math.random() - 0.5) * 28;
                particlePositions[offset + 1] = playerPosition.y + 1.5 + (((particlePositions[offset + 1] - playerPosition.y + 18 + 0.08) % 18) + 18) % 18;
                particlePositions[offset + 2] = playerPosition.z + Math.cos(elapsed * 0.1 + particlePhases[i]) * 24 + (Math.random() - 0.5) * 28;
            }
            particleGeometry.attributes.position.needsUpdate = true;
        }
        particles.material.opacity = 0.12 + daylight * 0.18 + (1 - daylight) * 0.2;
    }

    return { update, particles, foam };
}
