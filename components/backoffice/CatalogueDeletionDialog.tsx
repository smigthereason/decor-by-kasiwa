'use client';

import { useEffect, useRef, useState } from 'react';
type Balance={variantId:string;locationId:string;onHand:number;incoming:number};
type Preview={name:string;revision:string;scope:string;before:Balance[];replayed:boolean};
export default function CatalogueDeletionDialog({productId,scope,onClose,onDeleted}:{productId:string;scope:string;onClose:()=>void;onDeleted:()=>void}) {
  const ref=useRef<HTMLDialogElement>(null);
  const inFlight=useRef(false);
  const [reviewAgain,setReviewAgain]=useState(false);
  const [reviewVersion,setReviewVersion]=useState(0);
  const [preview,setPreview]=useState<Preview|null>(null);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(true);
  const endpoint=`/api/backoffice/products/${encodeURIComponent(productId)}/delete`;
  useEffect(()=>{ref.current?.showModal();},[]);
  useEffect(()=>{
    const abort=new AbortController();
    setLoading(true);setError('');setPreview(null);setReviewAgain(false);
    fetch(`${endpoint}?scope=${encodeURIComponent(scope)}`,{cache:'no-store',signal:abort.signal}).then(async res=>{
      const data=await res.json();if(!res.ok)throw new Error(data.message||'Unable to review deletion.');
      if(!Array.isArray(data.before))throw new Error('Stock review unavailable.');setPreview(data);
    }).catch(e=>{if(!abort.signal.aborted)setError(e instanceof Error?e.message:'Unable to review deletion.');}).finally(()=>{if(!abort.signal.aborted)setLoading(false);});
    return ()=>abort.abort();
  },[endpoint,scope,reviewVersion]);
  async function confirm(){
    if(!preview||inFlight.current||reviewAgain)return;inFlight.current=true;setBusy(true);setError('');
    try{
      const res=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({scope,confirmed:true,revision:preview.revision,before:preview.before})});
      const data=await res.json().catch(()=>null);
      if(!res.ok||data?.deleted!==true){setReviewAgain(true);throw new Error(data?.message||'Deletion not confirmed. Reopen the dialog to check the result.');}
      onDeleted();
    }catch(e){setReviewAgain(true);setError(e instanceof Error?e.message:'Deletion not confirmed.');}finally{inFlight.current=false;setBusy(false);}
  }
  const quantities=preview?.before.reduce((a,r)=>({onHand:a.onHand+r.onHand,incoming:a.incoming+r.incoming}),{onHand:0,incoming:0});
  return <dialog ref={ref} aria-labelledby="dbk189-delete-title" onCancel={event=>{event.preventDefault();if(!busy)onClose();}} className="m-auto max-h-[90vh] w-[min(94vw,460px)] overflow-auto rounded-2xl border hairline bg-[var(--paper)] p-6 text-[var(--ink)] shadow-xl backdrop:bg-black/40">
    <h2 id="dbk189-delete-title" className="text-xl font-semibold">Delete {scope==='*'?'product':'variant'}?</h2>
    <p className="mt-3 text-sm leading-6">{scope==='*'?'The product and all variants':'Only the selected variant'} will be permanently removed from active operations across all branches and sales channels. Previous sales and payment history are retained.</p>
    {loading&&<p role="status" className="mt-4 text-sm">Checking current stock…</p>}
    {preview&&<div className="mt-4 rounded-xl border hairline p-4 text-sm"><p className="font-semibold">{preview.name}</p><p className="mt-2">Locations: {new Set(preview.before.map(r=>r.locationId)).size}</p><p>On hand: {quantities?.onHand.toLocaleString()}</p><p>Incoming: {quantities?.incoming.toLocaleString()}</p>{preview.replayed&&<p className="mt-2">Stock removal already recorded. Confirm to finish catalogue synchronization.</p>}</div>}
    {scope!=='*'&&<p className="mt-3 text-xs">Other unsaved product edits will be discarded. Deleting the last active variant disables sales until a new variant is added and sales are enabled again.</p>}
    {error&&<p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
    {reviewAgain&&<button type="button" disabled={busy||loading} onClick={()=>setReviewVersion(v=>v+1)} className="mt-3 rounded border hairline px-3 py-2 text-sm">Review latest stock and deletion status</button>}
    <div className="mt-6 flex flex-wrap justify-end gap-3"><button type="button" autoFocus disabled={busy} onClick={onClose} className="rounded-full border hairline px-4 py-2 text-sm">Cancel</button><button type="button" disabled={!preview||busy||loading||reviewAgain} onClick={()=>void confirm()} className="rounded-full bg-red-700 px-4 py-2 text-sm text-white disabled:opacity-50">{busy?'Deleting…':preview?.replayed?'Finish deletion':'Delete permanently'}</button></div>
  </dialog>;
}
