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
    scene.add(sunlight.target);
    scene.add(moonlight.target);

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
        uRipples: { value: Array.from({ length: 24 }, () => new THREE.Vector4(0, 0, -100, 0)) },
        uWindStrength: { value: 0.5 }
    };
    const previousCompile = waterMaterial.onBeforeCompile;
    waterMaterial.onBeforeCompile = shader => {
        if (previousCompile) previousCompile(shader);
        Object.assign(shader.uniforms, waterUniforms);
        shader.vertexShader = shader.vertexShader.replace(
            "#include <common>",
            "#include <common>\nuniform float uTime;\nuniform float uWindStrength;\nvarying vec3 vWaterWorldPosition;"
        );
        shader.vertexShader = shader.vertexShader.replace(
            "#include <begin_vertex>",
            "#include <begin_vertex>\nvec4 waterWorldPosition = modelMatrix * vec4(position, 1.0);\nfloat waveA = sin(waterWorldPosition.x * 0.31 + waterWorldPosition.z * 0.17 + uTime * 0.85);\nfloat waveB = cos(waterWorldPosition.z * 0.42 - waterWorldPosition.x * 0.19 - uTime * 0.62);\nfloat waveC = sin((waterWorldPosition.x - waterWorldPosition.z) * 0.58 + uTime * 1.15);\ntransformed.y += (waveA * 0.075 + waveB * 0.043 + waveC * 0.018) * (0.45 + uWindStrength * 0.65);\nwaterWorldPosition = modelMatrix * vec4(transformed, 1.0);\nvWaterWorldPosition = waterWorldPosition.xyz;"
        );
        shader.fragmentShader = shader.fragmentShader.replace(
            "#include <common>",
            "#include <common>\nuniform float uTime;\nuniform vec3 uSkyColor;\nuniform float uWindStrength;\nuniform vec4 uRipples[24];\nvarying vec3 vWaterWorldPosition;"
        );
        shader.fragmentShader = shader.fragmentShader.replace(
            "#include <normal_fragment_maps>",
            `#include <normal_fragment_maps>
            vec3 waterDx = dFdx(vWaterWorldPosition);
            vec3 waterDy = dFdy(vWaterWorldPosition);
            vec3 waterWorldNormal = normalize(cross(waterDx, waterDy));
            if (waterWorldNormal.y < 0.0) waterWorldNormal = -waterWorldNormal;
            vec3 waterViewNormal = normalize(mat3(viewMatrix) * waterWorldNormal);
            normal = normalize(mix(normal, waterViewNormal, 0.58));`
        );
        shader.fragmentShader = shader.fragmentShader.replace(
            "#include <color_fragment>",
            `#include <color_fragment>
            vec3 skyReflection = mix(uSkyColor * 0.48, vec3(0.72, 0.82, 0.86), 0.30);
            float longWave = sin(vWaterWorldPosition.x * 0.42 + vWaterWorldPosition.z * 0.23 + uTime * 0.72);
            float crossWave = sin(vWaterWorldPosition.z * 0.67 - vWaterWorldPosition.x * 0.31 - uTime * 0.94);
            float movingReflection = pow(0.5 + 0.5 * sin(vWaterWorldPosition.x * 0.8 + vWaterWorldPosition.z * 0.38 + uTime * 1.1), 7.0);
            float waterFresnel = 0.08 + 0.13 * abs(longWave * crossWave);
            diffuseColor.rgb = mix(diffuseColor.rgb, skyReflection, waterFresnel);
            diffuseColor.rgb += vec3(0.12, 0.19, 0.17) * movingReflection * (0.045 + uWindStrength * 0.075);
            
            float rippleLight = 0.0;
            float rippleFoam = 0.0;
            for (int rippleIndex = 0; rippleIndex < 24; rippleIndex++) {
                vec4 ripple = uRipples[rippleIndex];
                float rippleAge = uTime - ripple.z;
                if (rippleAge < 0.0 || rippleAge > 2.8 || ripple.w <= 0.001) continue;
                float radius = rippleAge * 4.2;
                float distanceToRipple = length(vWaterWorldPosition.xz - ripple.xy);
                float ring = exp(-pow((distanceToRipple - radius) * 1.65, 2.0));
                float innerRing = exp(-pow((distanceToRipple - radius + 0.42) * 2.1, 2.0));
                float fade = (1.0 - rippleAge / 2.8) * ripple.w;
                rippleLight += ring * fade;
                rippleFoam += innerRing * fade;
            }
            diffuseColor.rgb += vec3(0.34, 0.48, 0.51) * min(0.85, rippleLight * 0.72);
            diffuseColor.rgb += vec3(0.55, 0.67, 0.65) * min(0.62, rippleFoam * 0.34);
            diffuseColor.rgb *= 0.97 + 0.03 * (0.5 + 0.5 * longWave);`
        );
        waterMaterial.userData.waterShader = shader;
    };
    waterMaterial.customProgramCacheKey = () => "swarmlord-water-displaced-normal-v6";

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

    const dayColor = new THREE.Color(0x83a9bd);
    const duskColor = new THREE.Color(0xc07852);
    const nightColor = new THREE.Color(0x080f20);
    const currentSky = new THREE.Color();
    const currentFog = new THREE.Color();
    const sunDirection = new THREE.Vector3();
    const warmHemisphereColor = new THREE.Color(0xffe2c1);
    const daytimeGroundColor = new THREE.Color(0x4c4935);
    let particleTimer = 0;

    function update(delta, elapsed, playerPosition, playerMoving = false) {
        // A complete day lasts six real-time minutes, with clearly visible
        // dawn, bright daylight, sunset and a genuinely darker night.
        const dayPhase = (0.36 + elapsed / 360) % 1;
        const angle = (dayPhase - 0.25) * Math.PI * 2;
        const elevation = Math.sin(angle);
        const daylight = THREE.MathUtils.smoothstep(elevation, -0.18, 0.22);
        const dusk = 1 - Math.min(1, Math.abs(elevation) * 3.2);
        // Let the sun genuinely pass below the horizon. Clamping its vertical
        // direction kept it permanently above the world and flattened the cycle.
        sunDirection.set(Math.cos(angle), elevation, 0.28).normalize();
        sunlight.position.set(
            playerPosition.x + sunDirection.x * 150,
            playerPosition.y + sunDirection.y * 150,
            playerPosition.z + sunDirection.z * 150
        );
        sunlight.target.position.copy(playerPosition);
        moonlight.position.set(
            playerPosition.x - sunDirection.x * 145,
            playerPosition.y - sunDirection.y * 145,
            playerPosition.z - sunDirection.z * 145
        );
        moonlight.target.position.copy(playerPosition);
        sunlight.intensity = 0.015 + daylight * 3.1;
        moonlight.intensity = (1 - daylight) * 0.48;
        ambientFillLight.intensity = 0.035 + daylight * 0.16;
        hemisphereLight.intensity = 0.10 + daylight * 1.12;
        hemisphereLight.color.set(0x9fb5d0).lerp(warmHemisphereColor, daylight * 0.42);
        hemisphereLight.groundColor.set(0x252b38).lerp(daytimeGroundColor, daylight * 0.55);

        currentSky.copy(nightColor).lerp(dayColor, daylight);
        currentSky.lerp(duskColor, dusk * 0.34);
        currentFog.copy(currentSky).multiplyScalar(0.78);
        scene.background.copy(currentSky);
        if (scene.fog) scene.fog.color.copy(currentFog);

        const windStrength = 0.48 + 0.34 * Math.sin(elapsed * 0.21) + 0.18 * Math.sin(elapsed * 0.47 + 1.3);
        const shader = waterMaterial.userData.waterShader;
        if (shader) {
            shader.uniforms.uTime.value = elapsed;
            shader.uniforms.uWindStrength.value = windStrength;
        }
        waterUniforms.uSkyColor.value.copy(currentSky);
        waterUniforms.uWindStrength.value = windStrength;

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

    let nextRipple = 0;
    function addWaterRipple(x, z, strength = 0.7) {
        const ripple = waterUniforms.uRipples.value[nextRipple];
        ripple.set(x, z, waterUniforms.uTime.value, THREE.MathUtils.clamp(strength, 0.1, 1.5));
        nextRipple = (nextRipple + 1) % waterUniforms.uRipples.value.length;
    }

    return { update, particles, foam, addWaterRipple };
}
