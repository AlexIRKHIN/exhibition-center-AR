import * as THREE from 'three';
import {GLTFLoader} from '/webjars/three/0.162.0/examples/jsm/loaders/GLTFLoader.js';
import {OrbitControls} from '/webjars/three/0.162.0/examples/jsm/controls/OrbitControls.js';

export async function viewModel(host,url) {
    const manager = new THREE.LoadingManager();
    manager.setURLModifier(path=>{
        if (!path.startsWith('data:') && !path.startsWith('blob:')) throw new Error('Модель содержит внешний ресурс');
        return path;
    });
    const data = await fetch(url);
    if (!data.ok) throw new Error('Не удалось загрузить модель');
    const model = await new GLTFLoader(manager).parseAsync(await data.arrayBuffer(),'');
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xe4e1d8);
    const object = model.scene;
    const bounds = new THREE.Box3().setFromObject(object);
    const center = bounds.getCenter(new THREE.Vector3());
    const radius = Math.max(bounds.getSize(new THREE.Vector3()).length()/2,0.01);
    object.position.sub(center);
    scene.add(object,new THREE.HemisphereLight(0xfffaf0,0x768277,2.4));
    const key = new THREE.DirectionalLight(0xffffff,3);
    key.position.set(3,5,4); scene.add(key);
    const renderer = new THREE.WebGLRenderer({antialias:true});
    host.append(renderer.domElement);
    const camera = new THREE.PerspectiveCamera(35,1,radius/100,radius*40);
    camera.position.set(radius*1.6,radius*1.1,radius*2.7);
    const controls = new OrbitControls(camera,renderer.domElement);
    controls.enablePan=false; controls.minDistance=radius; controls.maxDistance=radius*7;
    const resize=()=>{
        if (!host.clientWidth) return;
        renderer.setPixelRatio(Math.min(devicePixelRatio,2));
        renderer.setSize(host.clientWidth,host.clientHeight,false);
        camera.aspect=host.clientWidth/host.clientHeight; camera.updateProjectionMatrix();
        renderer.render(scene,camera);
    };
    const observer=new ResizeObserver(resize); observer.observe(host);
    controls.addEventListener('change',()=>renderer.render(scene,camera)); controls.update(); resize();
    return ()=>{
        observer.disconnect(); controls.dispose();
        object.traverse(node=>{
            node.geometry?.dispose();
            for(const material of [node.material].flat().filter(Boolean)){
                for(const value of Object.values(material)) if(value?.isTexture) value.dispose();
                material.dispose();
            }
        });
        renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove();
    };
}
