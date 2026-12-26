"use client";
import { useRef, useState } from "react";

type NoteEvent = { note: string; midi: number; frequency: number; start: number; end: number; confidence: number };
const NOTE_NAMES = ["C","C♯","D","D♯","E","F","F♯","G","G♯","A","A♯","B"];
function noteName(midi:number){return NOTE_NAMES[((midi%12)+12)%12]+(Math.floor(midi/12)-1);}
export default function SongAnalyzer(){
 const [file,setFile]=useState<File|null>(null),[events,setEvents]=useState<NoteEvent[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(""),[status,setStatus]=useState(""),[duration,setDuration]=useState(0);
 const input=useRef<HTMLInputElement>(null);
 async function analyze(){
  if(!file)return;setBusy(true);setError("");setEvents([]);setStatus("Loading the music transcription model…");
  let decodeCtx:AudioContext|null=null;
  try{
   if(file.size>35*1024*1024)throw new Error("الملف كبير. اختر ملفاً حجمه أقل من 35 MB.");
   decodeCtx=new (window.AudioContext||(window as any).webkitAudioContext)();
   const buffer=await decodeCtx.decodeAudioData(await file.arrayBuffer());const seconds=buffer.duration;setDuration(seconds);
   if(seconds>60)throw new Error("حالياً الحد الأقصى للتحليل 60 ثانية. قصّ المقطع إلى جزء أقصر.");
   const OfflineCtx=window.OfflineAudioContext||(window as any).webkitOfflineAudioContext;
   const offline=new OfflineCtx(1,Math.ceil(buffer.duration*22050),22050);
   const source=offline.createBufferSource();source.buffer=buffer;source.connect(offline.destination);source.start(0);
   setStatus("Converting audio to the model's mono 22.05 kHz format…");
   const resampled=await offline.startRendering();
   const [pitchModule,tfModule]=await Promise.all([import("@spotify/basic-pitch"),import("@tensorflow/tfjs")]);
   const {BasicPitch,outputToNotesPoly,noteFramesToTime,addPitchBendsToNoteEvents}=pitchModule;
   const tf=tfModule.default;
   setStatus("Loading neural transcription model…");await tf.ready();
   const modelUrl="https://cdn.jsdelivr.net/npm/@spotify/basic-pitch@1.0.1/model/model.json";
   const basicPitch=new BasicPitch(modelUrl);
   const frames:number[][]=[],onsets:number[][]=[],contours:number[][]=[];
   await basicPitch.evaluateModel(resampled,(f,o,c)=>{frames.push(...f);onsets.push(...o);contours.push(...c);},p=>setStatus(`AI transcription running… ${Math.round(p*100)}%`));
   setStatus("Converting model output into note events…");
   const notes=noteFramesToTime(addPitchBendsToNoteEvents(contours,outputToNotesPoly(frames,onsets,.25,.25,5)));
   const result:NoteEvent[]=notes.map(n=>({midi:n.pitchMidi,note:noteName(n.pitchMidi),frequency:440*Math.pow(2,(n.pitchMidi-69)/12),start:n.startTimeSeconds,end:n.startTimeSeconds+n.durationSeconds,confidence:Math.max(0,Math.min(1,n.amplitude))})).filter(n=>n.end-n.start>=.07).sort((a,b)=>a.start-b.start);
   setEvents(result);setStatus(result.length?`AI analysis complete · ${result.length} note events detected`:"No confident notes found. Try a clearer recording or isolate one instrument.");
  }catch(e:any){setError(e?.message||"Could not analyse this audio file.");setStatus("");}
  finally{if(decodeCtx&&decodeCtx.state!=="closed")await decodeCtx.close();setBusy(false);}
 }
 function exportCSV(){const rows=[["Start (s)","End (s)","Note","MIDI","Frequency (Hz)","Model confidence"],...events.map(e=>[e.start.toFixed(3),e.end.toFixed(3),e.note,e.midi,e.frequency.toFixed(2),Math.round(e.confidence*100)+"%"])];const csv=rows.map(r=>r.join(",")).join("\n");const url=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="learn-song-notes.csv";a.click();URL.revokeObjectURL(url);}
 async function exportMIDI(){const {Midi}=await import("@tonejs/midi");const midi=new Midi();const track=midi.addTrack();events.forEach(e=>track.addNote({midi:e.midi,time:e.start,duration:e.end-e.start,velocity:Math.max(.1,Math.min(1,e.confidence))}));const bytes=midi.toArray();const url=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:"audio/midi"}));const a=document.createElement("a");a.href=url;a.download="learn-song-transcription.mid";a.click();URL.revokeObjectURL(url);}
 return <div className="analyser">
  <div className="analyserIntro"><span className="analyserIcon">♫</span><div><h3>AI song note analyser</h3><p>Upload a short audio clip. A lightweight neural music-transcription model runs in your browser to estimate simultaneous notes and their timing.</p></div></div>
  <div className="uploadZone"><input ref={input} type="file" accept="audio/*,.wav,.mp3,.m4a,.ogg,.flac" onChange={e=>{setFile(e.target.files?.[0]||null);setEvents([]);setError("");setStatus("");}}/><button className="uploadButton" onClick={()=>input.current?.click()}>＋ Choose audio file</button><b>{file?.name||"No audio selected"}</b><small>MP3, WAV, M4A or browser-supported audio · up to 35 MB / 60 seconds</small>{file&&<button className="analyseButton" disabled={busy} onClick={analyze}>{busy?"Analysing…":"Analyse with AI →"}</button>}</div>
  {status&&<div className="analysisStatus">{status}</div>}{error&&<div className="analysisError">{error}</div>}
  {!!events.length&&<><div className="analysisSummary"><div><small>DURATION</small><b>{duration.toFixed(1)}s</b></div><div><small>NOTE EVENTS</small><b>{events.length}</b></div><div><small>UNIQUE NOTES</small><b>{new Set(events.map(e=>e.midi)).size}</b></div><button onClick={exportCSV}>Export CSV ↓</button><button onClick={exportMIDI}>Export MIDI ↓</button></div><div className="noteTableWrap"><table className="noteTable"><thead><tr><th>Time</th><th>Note</th><th>Frequency</th><th>Confidence</th></tr></thead><tbody>{events.slice(0,250).map((e,i)=><tr key={i}><td>{e.start.toFixed(2)}–{e.end.toFixed(2)}s</td><td><b>{e.note}</b></td><td>{e.frequency.toFixed(1)} Hz</td><td><span className="confidenceTrack"><i style={{width:Math.round(e.confidence*100)+"%"}}/></span></td></tr>)}</tbody></table>{events.length>250&&<p className="analyserFoot">Showing first 250 events. CSV and MIDI exports contain all detected notes.</p>}</div></>}
  <div className="analyserNotice"><b>About transcription accuracy</b><p>This version uses Spotify Basic Pitch, a trained polyphonic note-transcription model, rather than simple frequency peak detection. It can detect overlapping notes and export MIDI. It works best on one prominent instrument at a time; a full mixed song with vocals, drums and several instruments may still need source separation and manual correction. The result is an editable estimate, not a guaranteed exact score.</p></div>
 </div>;
}
