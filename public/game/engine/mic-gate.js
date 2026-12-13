const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const db=power=>Math.max(-100,10*Math.log10(Math.max(1e-10,power)));

/** A soft downward expander, not a speaker separator. All timing is sample-based. */
export class MicGate {
 constructor(sampleRate=48000){
  this.sampleRate=Number.isFinite(sampleRate)?clamp(sampleRate,8000,192000):48000;
  this.delay=new Float32Array(Math.round(this.sampleRate*.032));
  this.energyWindow=new Float64Array(Math.round(this.sampleRate*.005));
  this.delayPosition=0;this.energyPosition=0;this.energySum=0;
  this.floor=10**(-36/20);this.gain=this.floor;
  this.attack=Math.exp(-1/(this.sampleRate*.006));
  this.release=Math.exp(-1/(this.sampleRate*.12));
  this.holdSamples=Math.round(this.sampleRate*.24);this.hold=0;this.active=false;
  this.enabled=true;this.thresholdDb=-42;this.noiseDb=-52;
  this.calibrationRemaining=0;this.calibrationTotal=0;this.calibrationEnergy=0;
  this.calibrationWindow=0;this.calibrationWindows=0;
  this.histogram=new Uint32Array(201);
  this.stats={inputDb:-100,outputDb:-100,active:false,calibrating:false,progress:0,noiseDb:this.noiseDb,thresholdDb:this.thresholdDb,clipping:false};
  this.setOptions({thresholdDb:this.thresholdDb});
 }
 setOptions({thresholdDb,enabled}={}){
  if(Number.isFinite(thresholdDb))this.thresholdDb=clamp(thresholdDb,-65,-15);
  if(typeof enabled==='boolean')this.enabled=enabled;
  this.openPower=10**(this.thresholdDb/10);this.closePower=10**((this.thresholdDb-6)/10);
 }
 calibrate(seconds=2){
  this.calibrationTotal=Math.max(1,Math.round(this.sampleRate*clamp(Number.isFinite(seconds)?seconds:2,.2,10)));
  this.calibrationRemaining=this.calibrationTotal;this.calibrationEnergy=0;
  this.calibrationWindow=0;this.calibrationWindows=0;this.histogram.fill(0);
  this.clearEnvelope();this.stats.calibrating=true;this.stats.progress=0;
 }
 clearEnvelope(){
  this.delay.fill(0);this.energyWindow.fill(0);this.energySum=0;
  this.energyPosition=0;this.delayPosition=0;this.gain=this.floor;this.hold=0;this.active=false;
 }
 finishCalibration(){
  // The 60th percentile ignores isolated claps/clicks. Talking throughout this
  // interval cannot be distinguished from ambient sound; the UI asks for quiet.
  const target=Math.max(1,Math.ceil(this.calibrationWindows*.6));let count=0,bin=0;
  for(;bin<this.histogram.length;bin++){count+=this.histogram[bin];if(count>=target)break;}
  this.noiseDb=clamp(bin*.5-100,-100,0);
  this.setOptions({thresholdDb:this.noiseDb+10});this.clearEnvelope();
 }
 process(input,output){
  let inputEnergy=0,outputEnergy=0,clipping=false;
  const n=output.length;
  for(let i=0;i<n;i++){
   const raw=input?.[i]??0,x=Number.isFinite(raw)?raw:0,power=x*x;
   clipping||=Math.abs(x)>=.999;inputEnergy+=power;
   if(this.calibrationRemaining>0){
    this.calibrationEnergy+=power;this.calibrationWindow++;this.calibrationRemaining--;
    if(this.calibrationWindow>=Math.round(this.sampleRate*.01)||this.calibrationRemaining===0){
     const bin=Math.round((db(this.calibrationEnergy/this.calibrationWindow)+100)*2);
     this.histogram[clamp(bin,0,200)]++;this.calibrationWindows++;
     this.calibrationEnergy=0;this.calibrationWindow=0;
    }
    output[i]=0;if(this.calibrationRemaining===0)this.finishCalibration();continue;
   }
   this.energySum+=power-this.energyWindow[this.energyPosition];
   this.energyWindow[this.energyPosition]=power;
   this.energyPosition=(this.energyPosition+1)%this.energyWindow.length;
   const detected=Math.max(0,this.energySum)/this.energyWindow.length;
   if(detected>=this.openPower){this.active=true;this.hold=this.holdSamples;}
   else if(this.active&&detected>=this.closePower)this.hold=this.holdSamples;
   else if(this.hold>0)this.hold--;
   else this.active=false;
   const target=this.active?1:this.floor,coefficient=target>this.gain?this.attack:this.release;
   this.gain=target+(this.gain-target)*coefficient;
   const delayed=this.delay[this.delayPosition];this.delay[this.delayPosition]=x;
   this.delayPosition=(this.delayPosition+1)%this.delay.length;
   const y=delayed*(this.enabled?this.gain:1);
   output[i]=y;outputEnergy+=y*y;
  }
  Object.assign(this.stats,{inputDb:db(inputEnergy/Math.max(1,n)),outputDb:db(outputEnergy/Math.max(1,n)),active:this.calibrationRemaining>0?false:(this.enabled?this.active:true),calibrating:this.calibrationRemaining>0,progress:this.calibrationTotal?1-this.calibrationRemaining/this.calibrationTotal:0,noiseDb:this.noiseDb,thresholdDb:this.thresholdDb,clipping});
  return this.stats;
 }
}
