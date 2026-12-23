# three.js paketi

`three.bundle.min.js` = three **0.188.0** (MIT, `LICENSE`) + kullanılan eklentiler, tek ES modülü.
Yeniden üretmek için (boş bir klasörde):

```sh
npm init -y && npm install three@0.188.0 esbuild
# aşağıdaki içeriği entry.js olarak kaydet
npx esbuild entry.js --bundle --format=esm --minify --legal-comments=none --outfile=three.bundle.min.js
```

```js
export * from "three";
export { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
export { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
export { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
export { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
export { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
export { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
export { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
export { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
export { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
```
