import {MicGate} from './mic-gate.js';

class SaiyavetMicGateProcessor extends AudioWorkletProcessor {
 constructor(options){
  super();this.gate=new MicGate(sampleRate);this.gate.setOptions(options?.processorOptions||{});
  this.framesSinceMeter=0;this.wasCalibrating=false;this.empty=new Float32Array(128);
  this.port.onmessage=({data})=>{
   if(['configure','options','config'].includes(data?.type))this.gate.setOptions(data.options||data);
   if(data?.type==='calibrate'){this.gate.calibrate(data.seconds??2);this.wasCalibrating=true;}
  };
 }
 process(inputs,outputs){
  const output=outputs[0]?.[0];if(!output)return true;
  const input=inputs[0]?.[0]||this.empty;
  const stats=this.gate.process(input,output);
  // The pipeline requests mono. Copy to additional output channels defensively.
  for(let channel=1;channel<(outputs[0]?.length||0);channel++)outputs[0][channel].set(output);
  this.framesSinceMeter+=output.length;
  if(this.wasCalibrating&&!stats.calibrating){this.port.postMessage({type:'calibration-complete',stats});this.wasCalibrating=false;}
  if(this.framesSinceMeter>=sampleRate/15){this.port.postMessage({type:'meter',stats});this.framesSinceMeter=0;}
  return true;
 }
}
registerProcessor('saiyavet-mic-gate',SaiyavetMicGateProcessor);
