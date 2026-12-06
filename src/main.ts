import { 
  WebGLRenderer,
  TextureLoader,
} from 'three';

import { SceneManager } from './SceneManager';
import { AudioManager } from './AudioManager';

// visualizers
import { 
  VisualizerBase, 
  ConfigurableParameterRange,
  ConfigurableParameterToggle,
  ConfigurableParameterColor,
} from './visualizations/VisualizerBase';
import { Waveform } from './visualizations/Waveform';
import { CircularWaveform } from './visualizations/CircularWaveform';
import { LineWaveform } from './visualizations/LineWaveform';
import { Starfield } from './visualizations/Starfield';
import { Pixels } from './visualizations/Pixels';
import { ColorCubes } from './visualizations/ColorCubes';
import { CircularCubes } from './visualizations/CircularCubes';
import { SphericalCubes } from './visualizations/SphericalCubes';
import { Blob as AnimatedBlob } from './visualizations/Blob';
import { Spheres } from './visualizations/Spheres';
import { Waves } from './visualizations/Waves';
import { Lights } from './visualizations/Lights';
import { Orbits } from './visualizations/Orbits';
import { Ripples } from './visualizations/Ripples';
import { Peaks } from './visualizations/Peaks';
import { ImagePlane } from './visualizations/Image';

// global variables
let isPlaying = false;
let visualizer: VisualizerBase | null = null;

let isRecording = false;
let recordingOn = false;
let mediaRecorder: MediaRecorder | null = null;
let capturedVideoChunks: Blob[] = [];
let expectedStopTime: number | null = null; // should be record start time + duration of imported audio as unix timestamp

const audioManager = new AudioManager();

// visualizers that can be reset (because the placement of their objects is randomized)
const resettableViz = [
  'starfield',
  'lights',
  'ripples',
  'line-waveform',
];

// html elements
const importAudioBtn = document.getElementById('importAudio');
const canvasContainer = document.getElementById('canvasContainer');
const playBtn = document.getElementById('playVisualization');
const resetBtn = document.getElementById('resetVisualization');
const stopBtn = document.getElementById('stopVisualization');
const streamAudioFromDifferentTabBtn = document.getElementById('streamAudioFromDifferentTab');
const vizSelect = document.getElementById('visualizerChoice');
const toggleRecording = document.getElementById('toggleRecordingCheckbox');
const loadingMsg = document.getElementById('loadingMsg');
const drawer = document.querySelector('.drawer');
const visualizerOptions = document.getElementById('visualizerSpecificOptions');
const showDrawer = document.getElementById('showDrawer');
const hideDrawer = document.getElementById('hideDrawer');
const bgColorPicker = document.getElementById('bgColorPicker');
const vizColorPicker = document.getElementById('vizColorPicker');
const fftSizeDropdown = document.getElementById('fftSizeSelect');
const toggleWireframeCheckbox = document.getElementById('toggleWireframeInput');
const importImageBtn = document.getElementById('importImage');
if(importImageBtn) (importImageBtn as HTMLButtonElement).disabled = true;
const removeImageBtn = document.getElementById('removeImage');
if(removeImageBtn) (removeImageBtn as HTMLButtonElement).disabled = true;

// stuff for canvas recording
// helpful! https://devtails.xyz/@adam/how-to-record-html-canvas-using-mediarecorder-and-export-as-video
// https://stackoverflow.com/questions/77130824/is-it-possible-to-bind-a-html-canvas-to-an-ffmpeg-javascript-port-to-get-a-video
// https://stackoverflow.com/questions/62863547/save-canvas-data-as-mp4-javascript
// https://stackoverflow.com/questions/76706744/whats-the-most-performant-way-to-encode-an-mp4-video-of-frames-from-a-webgl-can
// https://stackoverflow.com/questions/60882162/im-not-able-to-view-the-total-length-of-the-recorded-video-and-the-timelines
// https://stackoverflow.com/questions/39302814/mediastream-capture-canvas-and-audio-simultaneously
// about recording quality via MediaRecorder:
// https://groups.google.com/g/discuss-webrtc/c/D_yf0-vFRzY
// https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder/videoBitsPerSecond
// https://stackoverflow.com/questions/65800159/how-do-you-determine-bitspersecond-for-media-recording
function getVideoBitsPerSecond(): number {
  const selectedOption = document.getElementById('recordingQuality');
  if(selectedOption === null){
    return 2500000; // default recording quality is 480p, which is 2.5 Mbps
  }
  
  return parseInt((selectedOption as HTMLSelectElement).value);
}

function startCanvasRecord(renderer: WebGLRenderer){
  if(!mediaRecorder){
    if(canvasContainer) canvasContainer.style.border = '3px solid #ff0000'; // red border
    
    const canvasStream = renderer.domElement.captureStream();
    
    const audioTrack = audioManager.mediaStreamDestination.stream.getAudioTracks()[0];
    canvasStream.addTrack(audioTrack); // make sure we record the audio too
    
    const videoBitsPerSec = getVideoBitsPerSecond();
    console.log(`recording video bits per second: ${videoBitsPerSec}`);
    
    mediaRecorder = new MediaRecorder(
      canvasStream,
      {
        videoBitsPerSecond: videoBitsPerSec,
        mimeType: 'video/webm; codecs=vp9'
      }
    );
    
    mediaRecorder.ondataavailable = (e) => {
      capturedVideoChunks.push(e.data);
    };
    
    mediaRecorder.onstop = () => {
      const blob = new Blob(capturedVideoChunks);
      const recordedVideoUrl = URL.createObjectURL(blob);
      const downloadLink = document.createElement('a');
      downloadLink.download = `${new Date()}_recording.webm`;
      downloadLink.href = recordedVideoUrl;
      downloadLink.target = '_blank';
      downloadLink.click();
      
      capturedVideoChunks = [];
    };
    
    mediaRecorder.start();
    
    expectedStopTime = Date.now() + audioManager.audioDurationInMs;
    console.log(`recording should stop @ ${expectedStopTime}, ${new Date(expectedStopTime)}`);
  }
}

function stopCanvasRecord(){
  if(mediaRecorder){
    if(canvasContainer) canvasContainer.style.border = '3px solid #aaff00'; // green border
    
    mediaRecorder.stop();
    mediaRecorder = null;
    expectedStopTime = null;
  }
}

function update(){
  renderer.render(scene, camera);
  requestAnimationFrame(update);
  if(visualizer && isPlaying){
    visualizer.update();
  }
  
  // if recording, check if now >= expectedStopTime and stop recording
  if(isRecording){
    const now = Date.now();
    if(expectedStopTime && now >= expectedStopTime){
      stopVisualization();
    }
  }
}

function playVisualization(){
  audioManager.play();
  isPlaying = true;
  
  if(recordingOn && !isRecording){
    console.log('starting record');
    startCanvasRecord(renderer);
    isRecording = true;
  }
}

function stopVisualization(){
  audioManager.stop();
  isPlaying = false;
  
  if(isRecording){
    console.log('stopping record');
    stopCanvasRecord();
    isRecording = false;
  }
}

function resetVisualization(){
  if(visualizer) visualizer.init();
}

function streamAudioFromDifferentTab(){
  if(audioManager){
    audioManager.streamFromDifferentTab();
    isPlaying = true;
    
    if(recordingOn && !isRecording){
      console.log('starting record');
      startCanvasRecord(renderer);
      isRecording = true;
    }
  }
}

function makeBoolToggle(name: string, parameter: ConfigurableParameterToggle): HTMLElement {
  const div = document.createElement('div');
  div.className = 'input';
  div.style.display = 'flex';
  div.style.alignItems = 'center';
  
  const label = document.createElement('label');
  label.textContent = name;
  label.htmlFor = `${name}-toggle`;
  
  const input = document.createElement('input');
  input.id = `${name}-toggle`;
  input.type = 'checkbox';
  input.checked = parameter.isOn;
  input.addEventListener('change', () => {
    parameter.isOn = !parameter.isOn;
  });
  
  div.appendChild(label);
  div.appendChild(input);
  
  return div;
}

function makeSlider(name: string, parameter: ConfigurableParameterRange): HTMLElement {
  const div = document.createElement('div');
  div.className = 'input';
  div.style.display = 'flex';
  div.style.alignItems = 'center';

  const label = document.createElement('label');
  label.textContent = name;
  label.htmlFor = `${name}-slider`;
  
  const currVal = document.createElement('p');
  currVal.textContent = parameter.value.toString();
  
  const input = document.createElement('input');
  input.id = `${name}-slider`;
  input.type = 'range';
  // the order in which we set these values appears to matter :/
  input.min = parameter.min.toString();
  input.max = parameter.max.toString();
  input.step = parameter.step.toString();
  input.value = parameter.value.toString();
  input.addEventListener('change', (evt: Event) => {
    const target = evt.target as HTMLInputElement;
    parameter.value = parseFloat(target.value);
    currVal.textContent = target.value.toString();
  });
  
  div.appendChild(label);
  div.appendChild(input);
  div.appendChild(currVal);
  
  return div;
}

function makeColorInput(name: string, parameter: ConfigurableParameterColor): HTMLElement {
  const div = document.createElement('div');
  div.className = 'input';
  div.style.display = 'flex';
  div.style.alignItems = 'center';

  const label = document.createElement('label');
  label.textContent = name;
  label.htmlFor = `${name}-input`;
  
  const input = document.createElement('input');
  input.id = `${name}-input`;
  input.type = 'color';
  input.value = parameter.defaultColor;
  
  div.appendChild(label);
  div.appendChild(input);
  
  // make sure to add the input element to parameter so the visualizer can reference it
  // to get the current color value
  parameter.inputElement = input;
  
  return div;
}

function displayVisualizerConfigurableParams(visualizer: VisualizerBase){
  // clear visualizer-specific parameter section
  visualizerOptions?.replaceChildren();
  
  // add current visualizer-specific parameters
  let currParamName = '';
  const params = Object.keys(visualizer.configurableParams);
  params.forEach(paramName => {
    const param = visualizer.configurableParams[paramName];
    if(param?.doNotShow){
      return;
    }
    
    // add hr element to separate parameters that don't have the same parameter name.
    // this allows us to group parameters in the same section if we want to.
    if(param?.parameterName !== currParamName){
      visualizerOptions?.appendChild(document.createElement('hr'));
      currParamName = param.parameterName || '';
    }
    
    if('isOn' in param){
      // simple on/off toggle
      const newToggleDiv = makeBoolToggle(paramName, param);
      visualizerOptions?.appendChild(newToggleDiv);
    }else if('defaultColor' in param){
      // color input
      const colorInput = makeColorInput(paramName, (param as ConfigurableParameterColor));
      visualizerOptions?.appendChild(colorInput);
    }else{
      // slider
      const newSliderDiv = makeSlider(paramName, (param as ConfigurableParameterRange));
      visualizerOptions?.appendChild(newSliderDiv);
    }
  });
}

function switchVisualizer(evt: Event){
  const selected = (evt.target as HTMLSelectElement).value;
  
  // reset camera in case it was rotated or moved
  camera.position.set(0, 2, 8); // TODO: store these important coordinates somewhere where it can be reused?
  camera.rotation.set(0, 0, 0);
  
  // the pixels shader visualizer is kinda weird and still a bit mysterious to me so for now,
  // make sure we force reset the analyser fft to 2048 since that seems to be the only working option atm
  if(selected === 'pixels'){
    if(fftSizeDropdown) (fftSizeDropdown as HTMLSelectElement).value = "2048";
    const newFftSize = 2048;
    if(audioManager) audioManager.changeFftSize(newFftSize);
  }
  
  switch(selected){
    case 'waveform':
      visualizer = new Waveform('waveform', sceneManager, audioManager, 50);
      visualizer.init();
      break;
    case 'circular-waveform':
      visualizer = new CircularWaveform('circular-waveform', sceneManager, audioManager, 80);
      visualizer.init();
      break;
    case 'line-waveform':
      visualizer = new LineWaveform('line-waveform', sceneManager, audioManager, 60); // pass a value n such that 360 % n == 0
      visualizer.init();
      break;
    case 'color-cubes':
      visualizer = new ColorCubes('color-cubes', sceneManager, audioManager, 100);
      visualizer.init();
      break;
    case 'circular-cubes':
      visualizer = new CircularCubes('circular-cubes', sceneManager, audioManager, 50);
      visualizer.init();
      break;
    case 'spherical-cubes':
      visualizer = new SphericalCubes('spherical-cubes', sceneManager, audioManager, 60);
      visualizer.init();
      break;
    case 'starfield':
      visualizer = new Starfield('starfield', sceneManager, audioManager, 200);
      visualizer.init();
      break;
    case 'pixels':
      visualizer = new Pixels('pixels', sceneManager, audioManager);
      visualizer.init();    
      break;
    case 'blob':
      visualizer = new AnimatedBlob('blob', sceneManager, audioManager);
      visualizer.init();
      break;
    case 'spheres':
      visualizer = new Spheres('spheres', sceneManager, audioManager, 50);
      visualizer.init();
      break;
    case 'waves':
      visualizer = new Waves('waves', sceneManager, audioManager, 50);
      visualizer.init();
      break;
    case 'lights':
      visualizer = new Lights('lights', sceneManager, audioManager, 30);
      visualizer.init();
      break;
    case 'orbits':
      visualizer = new Orbits('orbits', sceneManager, audioManager, 40);
      visualizer.init();
      break;
    case 'ripples':
      visualizer = new Ripples('ripples', sceneManager, audioManager, 50);
      visualizer.init();
      break;
    case 'peaks':
      visualizer = new Peaks('peaks', sceneManager, audioManager, 50);
      visualizer.init();
      break;
    case 'image':
      visualizer = new ImagePlane('imagePlane', sceneManager, audioManager);
      visualizer.init();
      break;
    default:
      break;
  }
  
  // only show image import/image clear buttons if the visualizer is the image visualizer
  if(selected === 'image'){
    if(importImageBtn) (importImageBtn as HTMLButtonElement).disabled = false;
    if(removeImageBtn) (removeImageBtn as HTMLButtonElement).disabled = false;
  }else{
    if(importImageBtn) (importImageBtn as HTMLButtonElement).disabled = true;
    if(removeImageBtn) (removeImageBtn as HTMLButtonElement).disabled = true;
  }
  
  // don't allow toggling fft size for the pixels shader visualizer
  if(selected === 'pixels'){
    if(fftSizeDropdown) (fftSizeDropdown as HTMLSelectElement).disabled = true;
  }else{
    if(fftSizeDropdown) (fftSizeDropdown as HTMLSelectElement).disabled = false;
  }
  
  if(toggleWireframeCheckbox) (toggleWireframeCheckbox as HTMLInputElement).checked = false;
  
  if(visualizer) displayVisualizerConfigurableParams(visualizer);
  
  // disable reset button if selected visualizer is not one of resettableViz
  if(resettableViz.includes(selected)){
    (resetBtn as HTMLButtonElement).disabled = false;
  }else{
    (resetBtn as HTMLButtonElement).disabled = true;
  }
}

// start
if(importAudioBtn) audioManager.setupInput((importAudioBtn as HTMLButtonElement));
audioManager.loadExample();

// setup some event listeners for buttons and inputs
playBtn?.addEventListener('click', playVisualization);
stopBtn?.addEventListener('click', stopVisualization);
resetBtn?.addEventListener('click', () => {
  // TODO: move this functionality under visualizer params? or disable button when selecting a non-resettable visualizer?
  if(visualizer && resettableViz.includes(visualizer.name)){
    resetVisualization();
  }
});
vizSelect?.addEventListener('change', switchVisualizer);

streamAudioFromDifferentTabBtn?.addEventListener('click', streamAudioFromDifferentTab);

toggleRecording?.addEventListener(
  'change', () => {
    recordingOn = !recordingOn;
  
    if(recordingOn){
      if(canvasContainer) canvasContainer.style.border = '3px solid #aaff00'; // green border
    }else{
      if(canvasContainer) canvasContainer.style.border = 'none';
    }
  }
);

showDrawer?.addEventListener('click', () => {
  if(drawer) (drawer as HTMLElement).style.display = 'block';
});

hideDrawer?.addEventListener('click', () => {
  if(drawer) (drawer as HTMLElement).style.display = 'none'; 
});

bgColorPicker?.addEventListener('change', (evt: Event) => {
  const target = evt.target as HTMLInputElement;
  if(sceneManager && target) sceneManager.updateSceneBackgroundColor(target.value);
});

vizColorPicker?.addEventListener('change', (evt: Event) => {
  const target = evt.target as HTMLInputElement;
  if(sceneManager && target) sceneManager.changeVisualizationColor(target.value);
  
  // some visualizers are made up of meshes that may not use MeshStandardMaterial
  // or have some other setup such that we can't rely on sceneManager.changeVisualizationColor
  if(visualizer) visualizer.changeVisualizationColor(target.value);
});

fftSizeDropdown?.addEventListener('change', (evt: Event) => {
  const target = evt.target as HTMLSelectElement;
  const newFftSize = parseInt(target.value);
  if(audioManager) audioManager.changeFftSize(newFftSize);
});

['lightX', 'lightY', 'lightZ'].forEach(axis => {
  const control = document.getElementById(axis);
  if(control){
    control.addEventListener('input', (evt: Event) => {
      const target = evt.target as HTMLInputElement;
      const val = parseInt(target.value);
      const text = document.getElementById(`${axis}Value`);
      if(text) text.textContent = `${val}`;
      if(sceneManager) sceneManager.updateSceneLighting(axis, val);
    });
  }
});

toggleWireframeCheckbox?.addEventListener('change', () => {
  sceneManager.toggleWireframe();
});

importImageBtn?.addEventListener('click', () => {
  // import image, create texture, apply it to all children of scene
  if(sceneManager){
    const input = document.createElement('input');
    input.type = 'file';
    input.addEventListener('change', getFile, false);
    input.click();
    
    function getFile(e: Event){
      const reader = new FileReader();
      
      const files = (e.target as HTMLInputElement)?.files
      
      if(files){
        const file = files[0];
      
        if(!file.type.match(/image.*/)){
          console.log("not a valid image");
          return;
        }
        
        reader.onloadend = function(){
          if(reader.result && typeof reader.result === 'string'){
            const newTexture = new TextureLoader().load(reader.result);
            sceneManager.updateTexture(newTexture);
          }
        };
        reader.readAsDataURL(file);
      }
    }
  }
});

removeImageBtn?.addEventListener('click', () => {
  // remove texture from all children of scene
  if(sceneManager){
    sceneManager.updateTexture(null);
  }
});

// 3d stuff setup
const sceneManager = new SceneManager((canvasContainer as HTMLDivElement)); // initializes a scene
const renderer = sceneManager.renderer;
const scene = sceneManager.scene;
const camera = sceneManager.camera;

// stuff has loaded, hide loading message
if(loadingMsg) loadingMsg.style.display = 'none';

// add color picker element to sceneManager so when we switch visualizers,
// if a default color is set and not changed by user, we can update the color picker to match
// TODO: do same with background color?
if(vizColorPicker){
  sceneManager.setHtmlColorPicker((vizColorPicker as HTMLInputElement));
}

visualizer = new Waveform('waveform', sceneManager, audioManager, 50);
visualizer.init();
displayVisualizerConfigurableParams(visualizer);

update();
