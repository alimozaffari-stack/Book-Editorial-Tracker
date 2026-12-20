import { useRef, useState } from 'react';

export function useDecision() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [prompt,setPrompt] = useState({question:'', action:''});
  const resolve = useRef<((accepted:boolean)=>void) | null>(null);
  function ask(question:string, action:string) {
    if (!dialog.current || resolve.current) return Promise.resolve(false);
    setPrompt({question,action});
    return new Promise<boolean>(done => {
      resolve.current = done;
      dialog.current!.returnValue = '';
      dialog.current!.showModal();
    });
  }
  function finish(accepted:boolean) {
    const done = resolve.current;
    resolve.current = null;
    dialog.current?.close();
    done?.(accepted);
  }
  const decision = <dialog ref={dialog} role="alertdialog" aria-label="Confirm changes" aria-describedby="decision-question"
    className="m-auto w-[min(90vw,28rem)] rounded-xl bg-white p-5 text-sm shadow-xl backdrop:bg-black/40"
    onCancel={event=>{event.stopPropagation(); event.preventDefault(); finish(false);}}>
    <p id="decision-question" className="mb-5 leading-relaxed">{prompt.question}</p>
    <div className="flex flex-wrap justify-end gap-3">
      <button type="button" className="rounded-md border px-3 py-2 font-semibold text-accent" onClick={()=>finish(false)}>Go back</button>
      <button type="button" className="rounded-md bg-accent px-3 py-2 font-semibold text-white" onClick={()=>finish(true)}>{prompt.action}</button>
    </div>
  </dialog>;
  return {ask,decision};
}
