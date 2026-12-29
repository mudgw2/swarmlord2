import * as THREE from "three";
import { createProceduralMinionGeometry } from "./minion-geometry.js";

const active = new WeakMap();

/** Mounts a lightweight, independently rendered model preview in a container. */
export function mountMinionPreview(container, typeId = "bug", color = "#ffffff", stageId = "") {
    if (!container) return () => {};
    active.get(container)?.();
    container.replaceChildren();
    const width = Math.max(180, container.clientWidth || 320);
    const height = Math.max(150, container.clientHeight || 220);
    const renderer = new THREE.WebGLRenderer({ antialias:true, alpha:true, powerPreference:"low-power" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(width,height,false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.append(renderer.domElement);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x171d19);
    const camera = new THREE.PerspectiveCamera(34,width/height,0.1,30);
    camera.position.set(2.1,1.55,2.7);
    camera.lookAt(0,0.18,0);
    scene.add(new THREE.HemisphereLight(0xdce8ff,0x40382c,2.0));
    const key = new THREE.DirectionalLight(0xffe2bd,2.5);
    key.position.set(-3,5,4); scene.add(key);
    const fill = new THREE.DirectionalLight(0x9db9d2,1.0);
    fill.position.set(3,2,-3); scene.add(fill);
    const geometry = createProceduralMinionGeometry(typeId, stageId);
    const material = new THREE.MeshStandardMaterial({color,roughness:0.82,vertexColors:true});
    const model = new THREE.Mesh(geometry,material);
    const stageGrowth = ({ larva:0.88, spiderling:0.88, chick:0.86, pup:0.9, worker:1, webber:1.08, raven:1.12, hunter:1.10, warrior:1.16, builder:1.12, stalker:1.20, alpha:1.22, elite:1.28 })[String(stageId).toLowerCase()] || 1;
    model.scale.setScalar(1.35 * stageGrowth);
    model.position.y = -0.03;
    model.rotation.y = -0.35;
    scene.add(model);
    let pointerDown=false,lastX=0,rotationVelocity=0,raf=0,disposed=false;
    const onDown=e=>{pointerDown=true;lastX=e.clientX;container.setPointerCapture?.(e.pointerId);};
    const onMove=e=>{if(!pointerDown)return;rotationVelocity+=(e.clientX-lastX)*0.008;lastX=e.clientX;};
    const onUp=()=>{pointerDown=false;};
    const onWheel=e=>{e.preventDefault();camera.position.multiplyScalar(e.deltaY>0?1.08:0.92);camera.position.clampLength(1.8,7);camera.lookAt(0,0.18,0);};
    renderer.domElement.addEventListener("pointerdown",onDown);
    renderer.domElement.addEventListener("pointermove",onMove);
    renderer.domElement.addEventListener("pointerup",onUp);
    renderer.domElement.addEventListener("pointercancel",onUp);
    renderer.domElement.addEventListener("wheel",onWheel,{passive:false});
    const resize=new ResizeObserver(()=>{const w=Math.max(180,container.clientWidth),h=Math.max(150,container.clientHeight);camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setSize(w,h,false);});
    resize.observe(container);
    const observer=new IntersectionObserver(entries=>{if(entries[0]?.isIntersecting)render();else if(raf){cancelAnimationFrame(raf);raf=0;}});
    observer.observe(container);
    function render(){if(disposed||raf)return;raf=requestAnimationFrame(()=>{raf=0;if(disposed)return;model.rotation.y+=pointerDown?0:0.003;model.rotation.y+=rotationVelocity;rotationVelocity*=0.88;renderer.render(scene,camera);render();});}
    render();
    const cleanup=()=>{disposed=true;if(raf)cancelAnimationFrame(raf);observer.disconnect();resize.disconnect();renderer.domElement.removeEventListener("pointerdown",onDown);renderer.domElement.removeEventListener("pointermove",onMove);renderer.domElement.removeEventListener("pointerup",onUp);renderer.domElement.removeEventListener("pointercancel",onUp);renderer.domElement.removeEventListener("wheel",onWheel);material.dispose();renderer.dispose();renderer.domElement.remove();active.delete(container);};
    active.set(container,cleanup);
    return cleanup;
}
