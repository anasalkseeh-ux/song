"use client";
import { useRef, useState } from "react";

type NoteEvent = { note: string; midi: number; frequency: number; start: number; end: number; confidence: number };
const NOTE_NAMES = ["C","C♯","D","D♯","E","F","F♯","G","G♯","A","A♯","B"];
function noteName(midi:number){return NOTE_NAMES[((midi%12)+12)%12]+(Math.floor(midi/12)-1);}
function fft(re:Float64Array,im:Float64Array){
 const n=re.length;
 for(let i=1,j=0;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j){[re[i],re[j]]=[re[j],re[i]];[im[i],im[j]]=[im[j],im[i]];}}
 for(let len=2;len<=n;len<<=1){const angle=-2*Math.PI/len,wlenR=Math.cos(angle),wlenI=Math.sin(angle);for(let i=0;i<n;i+=len){let wr=1,wi=0;for(let j=0;j<len/2;j++){const uR=re[i+j],uI=im[i+j],vR=re[i+j+len/2]*wr-im[i+j+len/2]*wi,vI=re[i+j+len/2]*wr+im[i+j+len/2]*wi;re[i+j]=uR+vR;im[i+j]=uI+vI;re[i+j+len/2]=uR-vR;im[i+j+len/2]=uI-vI;const nextR=wr*wlenR-wi*wlenI;wi=wr*wlenI+wi*wlenR;wr=nextR;}}}
}
function detectPeaks(samples:Float32Array,rate:number){
 const n=samples.length,re=new Float64Array(n),im=new Float64Array(n);let rms=0;
 for(let i=0;i<n;i++){const v=samples[i];rms+=v*v;re[i]=v*(0.5-0.5*Math.cos(2*Math.PI*i/(n-1)));}
 if(Math.sqrt(rms/n)<0.006)return [];
 fft(re,im);const mags=new Float64Array(n/2);let max=0;
 for(let i=1;i<n/2;i++){mags[i]=Math.hypot(re[i],im[i]);if(mags[i]>max)max=mags[i];}
 const candidates:{freq:number;mag:number}[]=[];
 for(let i=2;i<n/2-1;i++){if(mags[i]>mags[i-1]&&mags[i]>=mags[i+1]&&mags[i]>max*.13){const d=.5*(mags[i-1]-mags[i+1])/(mags[i-1]-2*mags[i]+mags[i+1]||1);const f=(i+d)*rate/n;if(f>=65&&f<=1400)candidates.push({freq:f,mag:mags[i]});}}
 candidates.sort((a,b)=>b.mag-a.mag);
 const chosen:{freq:number;mag:number}[]=[];
 for(const p of candidates){if(chosen.some(q=>{const ratio=p.freq/q.freq;return Math.abs(ratio-Math.round(ratio))<.045&&ratio>=1.9&&ratio<=5.1;}))continue;chosen.push(p);if(chosen.length===4)break;}
 return chosen.map(p=>({midi:Math.round(69+12*Math.log2(p.freq/440)),frequency:p.freq,confidence:Math.min(1,p.mag/max)}));
}
export default function SongAnalyzer(){
 const [file,setFile]=useState<File|null>(null),[events,setEvents]=useState<NoteEvent[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(""),[status,setStatus]=useState(""),[duration,setDuration]=useState(0);
 const input=useRef<HTMLInputElement>(null);
 async function analyze(){
  if(!file)return;setBusy(true);setError("");setEvents([]);setStatus("Loading audio…");
  try{
   if(file.size>35*1024*1024)throw new Error("الملف كبير. اختر ملفاً حجمه أقل من 35 MB.");
   const C=window.AudioContext||(window as any).webkitAudioContext;if(!C)throw new Error("المتصفح لا يدعم Web Audio.");
   const ctx=new C();const buffer=await ctx.decodeAudioData(await file.arrayBuffer());const seconds=buffer.duration;setDuration(seconds);
   if(seconds>90)throw new Error("حالياً الحد الأقصى للتحليل 90 ثانية. قصّ المقطع إلى جزء أقصر.");
   const mono=new Float32Array(buffer.length);for(let c=0;c<buffer.numberOfChannels;c++){const data=buffer.getChannelData(c);for(let i=0;i<data.length;i++)mono[i]+=data[i]/buffer.numberOfChannels;}
   const size=16384,hop=8192,frames=Math.max(1,Math.floor((mono.length-size)/hop)+1),raw:{midi:number;frequency:number;confidence:number;time:number}[]=[];
   for(let frame=0;frame<frames;frame++){const start=frame*hop,chunk=new Float32Array(size);for(let j=0;j<size;j++)chunk[j]=mono[start+j]||0;const peaks=detectPeaks(chunk,buffer.sampleRate);for(const p of peaks)raw.push({...p,time:start/buffer.sampleRate});if(frame%12===0){setStatus(`Analysing audio… ${Math.round(frame/frames*100)}%`);await new Promise(r=>setTimeout(r,0));}}
   const grouped=new Map<number,NoteEvent[]>();for(const p of raw){const arr=grouped.get(p.midi)||[];const last=arr[arr.length-1];if(last&&p.time-last.end<.34){last.end=p.time+size/buffer.sampleRate;last.confidence=Math.max(last.confidence,p.confidence);}else arr.push({note:noteName(p.midi),midi:p.midi,frequency:p.frequency,start:p.time,end:p.time+size/buffer.sampleRate,confidence:p.confidence});grouped.set(p.midi,arr);}
   const result=[...grouped.values()].flat().filter(e=>e.end-e.start>=.12).sort((a,b)=>a.start-b.start);
   setEvents(result);setStatus(result.length?`Analysis complete · ${result.length} note events detected`:"No clear pitched notes found. Try a cleaner recording or a louder section.");await ctx.close();
  }catch(e:any){setError(e?.message||"Could not analyse this audio file.");setStatus("");}finally{setBusy(false);}
 }
 function exportCSV(){const rows=[["Start (s)","End (s)","Note","MIDI","Frequency (Hz)","Confidence"],...events.map(e=>[e.start.toFixed(3),e.end.toFixed(3),e.note,e.midi,e.frequency.toFixed(2),Math.round(e.confidence*100)+"%"])];const csv=rows.map(r=>r.join(",")).join("\n");const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="learn-song-notes.csv";a.click();URL.revokeObjectURL(url);}
 return <div className="analyser">
  <div className="analyserIntro"><span className="analyserIcon">♫</span><div><h3>Song note analyser</h3><p>Upload a short audio clip. LEARN analyses the sound locally in your browser and estimates note pitches and their timing.</p></div></div>
  <div className="uploadZone"><input ref={input} type="file" accept="audio/*,.wav,.mp3,.m4a,.ogg,.flac" onChange={e=>{setFile(e.target.files?.[0]||null);setEvents([]);setError("");setStatus("");}}/><button className="uploadButton" onClick={()=>input.current?.click()}>＋ Choose audio file</button><b>{file?.name||"No audio selected"}</b><small>MP3, WAV, M4A or browser-supported audio · up to 35 MB / 90 seconds</small>{file&&<button className="analyseButton" disabled={busy} onClick={analyze}>{busy?"Analysing…":"Analyse notes →"}</button>}</div>
  {status&&<div className="analysisStatus">{status}</div>}{error&&<div className="analysisError">{error}</div>}
  {!!events.length&&<><div className="analysisSummary"><div><small>DURATION</small><b>{duration.toFixed(1)}s</b></div><div><small>NOTE EVENTS</small><b>{events.length}</b></div><div><small>UNIQUE NOTES</small><b>{new Set(events.map(e=>e.midi)).size}</b></div><button onClick={exportCSV}>Export CSV ↓</button></div><div className="noteTableWrap"><table className="noteTable"><thead><tr><th>Time</th><th>Note</th><th>Frequency</th><th>Confidence</th></tr></thead><tbody>{events.slice(0,250).map((e,i)=><tr key={i}><td>{e.start.toFixed(2)}–{e.end.toFixed(2)}s</td><td><b>{e.note}</b></td><td>{e.frequency.toFixed(1)} Hz</td><td><span className="confidenceTrack"><i style={{width:Math.round(e.confidence*100)+"%"}}/></span></td></tr>)}</tbody></table>{events.length>250&&<p className="analyserFoot">Showing first 250 events. The CSV export contains all detected events.</p>}</div></>}
  <div className="analyserNotice"><b>Accuracy note</b><p>This first analyser uses spectral peak detection. It works best with clear single-note instruments and isolated melodic lines. Full polyphonic transcription (separating piano chords, bass, vocals and drums into a complete score) needs a dedicated trained music-transcription model; this estimate is not a verified sheet music score.</p></div>
 </div>;
}
