// three-globe / three-render-objects import WebGPU, TSL and h3-js for heatmap, hexbin and WebGPU
// modes this game never uses. Stubbing them cuts ~2.5 MB of minified JS.
// shortcut: those globe.gl layers throw if ever enabled; drop the alias in vite.config.js before using them.
const unused = () => {
  throw new Error('This globe.gl feature is stubbed out in vite.config.js');
};
export const WebGPURenderer = unused;
export const StorageInstancedBufferAttribute = unused;
export const latLngToCell = unused;
export const cellToLatLng = unused;
export const cellToBoundary = unused;
export const polygonToCells = unused;
