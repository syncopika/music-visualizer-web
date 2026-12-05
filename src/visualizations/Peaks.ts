import { 
  VisualizerBase,
  ConfigurableParameterRange,
  ConfigurableParameterToggle,
} from './VisualizerBase';
import { SceneManager } from '../SceneManager';
import { AudioManager } from '../AudioManager';

import {
  Mesh,
  BoxGeometry,
  MeshBasicMaterial,
  Vector3,
  Group,
  LineSegments,
  LineBasicMaterial,
  BufferGeometry,
  Float32BufferAttribute,
} from 'three';

type Peak = {
  cubeIdx: number; // the index of the visualization cube to use
  dataIdx: number; // the index of the audio buffer whose data value we'll use for the cube
  neighbors: number[]; // the indices of the neighbors of the cube
};

export class Peaks extends VisualizerBase {
  numObjects: number;
  visualization: Group;
  columns: number;
  lastTime: number;
  scaleTo: number[];
  peaks: Peak[]; // array of indexes, each corresponding to a visualization cube that will be affected by the audio data
  grid: LineSegments | null;
  
  constructor(
    name: string, 
    sceneManager: SceneManager,
    audioManager: AudioManager, 
    size: number,
    columns?: number
  ){
    super(name, sceneManager, audioManager);
    this.numObjects = size;
    this.visualization = new Group();
    this.lastTime = this.clock.getElapsedTime();
    this.scaleTo = [];
    this.columns = columns || 20; // TODO: make this configurable?
    this.peaks = [];
    this.grid = null;
    
    const params: Record<string, ConfigurableParameterRange | ConfigurableParameterToggle> = {
      'zSeparation': {value: -1.2, min: -10, max: -2, step: 1, doNotShow: true}, // TODO: not sure how to handle this one atm
      'xSeparation': {value: 3, min: 1, max: 10, step: 1, doNotShow: true},    // TODO: not sure how to handle this one atm
      'speed': {value: 0.1, min: 0, max: 0.5, step: 0.01},
      'yPos': {value: -2, min: -10, max: 10, step: 1},
    };
    
    Object.keys(params).forEach(p => this.configurableParams[p] = params[p]);
    
    (this.configurableParams.afterimagePass as ConfigurableParameterToggle).isOn = true;
  }
  
  init(){
    // clear the scene
    this.scene.children.forEach(c => {
      if(
        !c.type.toLowerCase().includes('camera') && 
        !c.type.toLowerCase().includes('light'))
      {  
        this.scene.remove(c);
      }
    });
    
    const numObjects = this.numObjects;
    
    const params = this.configurableParams;
    const xSeparation = params.xSeparation as ConfigurableParameterRange;
    const zSeparation = params.zSeparation as ConfigurableParameterRange;
    const yPos = params.yPos as ConfigurableParameterRange;
    
    const defaultColor = '#ffffdd';
    if(!this.sceneManager.selectedColor && this.sceneManager.htmlColorPicker){
      this.sceneManager.htmlColorPicker.value = defaultColor;
    }

    const createVisualizationCube = (): Mesh => {
      const boxGeometry = new BoxGeometry(0.07, 0.07, 0.07);
      const color = this.sceneManager.selectedColor ? this.sceneManager.selectedColor : defaultColor;
      const boxMaterial = new MeshBasicMaterial({color}); // TODO: color gradient?
      const box = new Mesh(boxGeometry, boxMaterial);
      box.receiveShadow = true;
      box.castShadow = true;
      return box;
    };
    
    const getCubeNeighbors = (cubeIdx: number): number[] => {
      // cubes are added to this.visualization in row x column order
      // e.g. for every row, for every column, add cube to visualization
      const neighbors = [];
      
      const currCubeCol = cubeIdx % this.columns;
      const currCubeRow = Math.floor(cubeIdx / this.columns);
      
      // right neighbor (and making sure we don't count a cube at the start of the next row as a neighbor if this curr cube is at the end of a row)
      if(this.visualization.children[cubeIdx + 1] && Math.floor((cubeIdx + 1) / this.columns) === currCubeRow){
        neighbors.push(cubeIdx + 1);
      }
      
      // left neighbor (and making sure we don't count a cube at the end of the previous row as a neighbor if this curr cube is at the start of a row)
      if(this.visualization.children[cubeIdx - 1] && Math.floor((cubeIdx - 1) / this.columns) === currCubeRow){
        neighbors.push(cubeIdx - 1);
      }
      
      const cubeIdxBelow = (currCubeRow + 1) * this.columns + currCubeCol;
      if(this.visualization.children[cubeIdxBelow]){
        neighbors.push(cubeIdxBelow);
      }
      
      const cubeIdxBelowRight = (currCubeRow + 1) * this.columns + currCubeCol + 1;
      if(this.visualization.children[cubeIdxBelowRight] && Math.floor(cubeIdxBelowRight / this.columns) === currCubeRow + 1){
        neighbors.push(cubeIdxBelowRight);
      }
      
      const cubeIdxBelowLeft = (currCubeRow + 1) * this.columns + currCubeCol - 1;
      if(this.visualization.children[cubeIdxBelowLeft] && Math.floor(cubeIdxBelowLeft / this.columns) !== currCubeRow){
        neighbors.push(cubeIdxBelowLeft);
      }
      
      return neighbors;
    };
    
    // for creating the grid
    const gridVertices = [];
    
    let currZ = 0;
    let gridVertexIdx = 0;
    for(let i = 0; i < numObjects; i++){
      let currX = -(Math.floor(this.columns / 2 * xSeparation.value));
      
      for(let j = 0; j < this.columns; j++){
        const newCube = createVisualizationCube();
        
        newCube.position.x = currX;
        newCube.position.z = currZ;
        
        gridVertices.push(newCube.position.x, newCube.position.y, newCube.position.z);
        
        // hacky but helpful to record initial y pos to use when determining next y position
        // @ts-expect-error: TS2339
        newCube.intialYPos = 0;
        
        // again adding a new attribute to keep track of corresponding grid vertex
        // @ts-expect-error: TS2339
        newCube.gridVertexIdx = gridVertexIdx;
        
        this.visualization.add(newCube);
        
        currX += xSeparation.value;
        
        gridVertexIdx++;
      }
      
      currZ += zSeparation.value;
    }
    
    this.scene.add(this.visualization);
    
    this.visualization.position.y += yPos.value;
    
    // then select the cubes to be affected by the audio data
    // do a random sampling of cubes
    const bufferLength = this.audioManager.analyser.frequencyBinCount;
    const visualizationSize = this.visualization.children.length;
    for(let i = 0; i < this.numObjects; i++){
      // each randomly selected cube will map to a random audio data buffer idx
      const randCubeIdx = Math.floor(Math.random() * visualizationSize);
      const randBufferIdx = Math.floor(Math.random() * bufferLength);
      
      this.peaks.push({
        cubeIdx: randCubeIdx,
        dataIdx: randBufferIdx,
        neighbors: getCubeNeighbors(randCubeIdx),
      });
    }
    
    // create the grid
    const gridGeometry = new BufferGeometry();
    gridGeometry.setAttribute('position', new Float32BufferAttribute(gridVertices, 3));
    
    // connect the vertices
    const gridIndices = [];
    for(let i = 0; i < visualizationSize; i++){
      const neighbors = getCubeNeighbors(i);
      const currGridVertexIdx = i;
      
      neighbors.forEach(n => {
        gridIndices.push(currGridVertexIdx, n);
      });
    }
    
    gridGeometry.setIndex(gridIndices);
    
    const color = this.sceneManager.selectedColor ? this.sceneManager.selectedColor : defaultColor;
    const gridMat = new LineBasicMaterial({color, transparent: true, opacity: 0.7});
    this.grid = new LineSegments(gridGeometry, gridMat);
    this.grid.position.y += yPos.value;
    
    this.scene.add(this.grid);
  }
  
  update(){
    const elapsedTime = this.clock.getElapsedTime();
    
    const bufferLength = this.audioManager.analyser.frequencyBinCount;
    const buffer = this.audioManager.buffer;
    const numObjects = this.numObjects;
    
    this.audioManager.analyser.getByteTimeDomainData(buffer);
    
    const scaleToIsEmpty = this.scaleTo.length === 0;
    const timeInterval = 0.15;
    const factor = 16;
    
    const params = this.configurableParams;
    const zSeparation = params.zSeparation as ConfigurableParameterRange;
    const speed = params.speed as ConfigurableParameterRange;
    const yPos = params.yPos as ConfigurableParameterRange;
    
    if(elapsedTime - this.lastTime >= timeInterval){
      this.lastTime = elapsedTime;
      
      // set up next scaleTo value for each row of cubes
      this.peaks.forEach((peak, idx) => {
        const { dataIdx } = peak;
        const value = buffer[dataIdx] / 255;
        const newVal = value * factor;

        if(scaleToIsEmpty){
          this.scaleTo.push(newVal);
        }else{
          this.scaleTo[idx] = newVal;
        }
      })
    }else{
      const lerpAmount = (elapsedTime - this.lastTime) / timeInterval;

      const randomValToScaleTo = (cube: Mesh, value: number) => {
        const currCubeYPos = cube.position.y;
        // @ts-expect-error: TS2339
        if(Math.abs(currCubeYPos - (value + cube.initialYPos)) < 0.2){
          return currCubeYPos;
        }
        return value / 2;//(Math.random() * 2 + 2);
      }

      this.peaks.forEach((peak, idx) => {
        const { cubeIdx, dataIdx, neighbors } = peak;
        const cube = this.visualization.children[cubeIdx];
        
        const value = buffer[dataIdx] / 255;
        const newVal = value * factor;
        
        let valToScaleTo;
        
        if(scaleToIsEmpty){
          this.scaleTo.push(newVal);
          valToScaleTo = newVal;
        }else{
          valToScaleTo = this.scaleTo[idx];
        }
        
        cube.position.lerpVectors(
          cube.position,
          // @ts-expect-error: TS2339
          new Vector3(cube.position.x, valToScaleTo + cube.intialYPos, cube.position.z), 
          lerpAmount,
        );
        
        // update grid vertex
        const gridVertexIdx = cube.gridVertexIdx; 
        const gridGeometryPosition = this.grid.geometry.attributes.position;
        gridGeometryPosition.setXYZ(gridVertexIdx, cube.position.x, valToScaleTo + cube.intialYPos, cube.position.z);
        gridGeometryPosition.needsUpdate = true;
        
        neighbors.forEach((neighborIdx) => {
          const neighborCube = this.visualization.children[neighborIdx];
          neighborCube.position.lerpVectors(
            neighborCube.position,
            // @ts-expect-error: TS2339
            new Vector3(
              neighborCube.position.x, 
              randomValToScaleTo(neighborCube, valToScaleTo) + neighborCube.intialYPos, 
              neighborCube.position.z
            ), 
            lerpAmount,
          );
          
          const gridVertexIdx = neighborCube.gridVertexIdx; 
          const gridGeometryPosition = this.grid.geometry.attributes.position;
          gridGeometryPosition.setXYZ(
            gridVertexIdx,
            neighborCube.position.x, 
            randomValToScaleTo(neighborCube, valToScaleTo) + neighborCube.intialYPos,
            neighborCube.position.z
          );
          gridGeometryPosition.needsUpdate = true;
        });
        
      });
    }
    
    /* move all cubes forward
    const cubes = this.visualization.children;
    cubes.forEach((cube, idx) => {
      cube.position.z += speed.value;
      
      if(cube.position.z > this.camera.position.z + 20){
        //cube.material.color = new Color('#000000');
        if(idx === 0){
          cube.position.z = rows[rows.length - 1].children[0].position.z + zSeparation.value; // all cubes in a row should have the same z position
        }else{
          cube.position.z = rows[idx - 1].children[0].position.z + zSeparation.value;
        }
      }
    });*/
    
    // update grid color as needed
    if(this.sceneManager.selectedColor && this.grid.material.color !== this.sceneManager.selectedColor){
      this.grid.material.color.set(this.sceneManager.selectedColor);
    }
    
    if(this.visualization.position.y !== yPos.value){
      this.visualization.position.y = yPos.value;
      this.grid.position.y = yPos.value;
    }
    
    this.doPostProcessing();
  }
  
}
