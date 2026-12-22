import { useEffect } from 'react';

// Also used by the save-retry callback, outside a component render.
export function askEditor(question: string, action = 'Discard changes', safe = 'Go back'): Promise<boolean> {
  if (document.querySelector('dialog[data-decision]')) return Promise.resolve(false);
  const dialog = document.createElement('dialog');
  dialog.dataset.decision = '';
  dialog.setAttribute('role','alertdialog');
  dialog.setAttribute('aria-label','Confirm changes');
  dialog.setAttribute('aria-describedby','decision-question');
  dialog.className = 'm-auto w-[min(90vw,28rem)] rounded-xl bg-white p-5 text-sm shadow-xl backdrop:bg-black/40';
  const prompt = document.createElement('p');
  prompt.id = 'decision-question';
  prompt.className = 'mb-5 leading-relaxed';
  prompt.textContent = question;
  const buttons = document.createElement('div');
  buttons.className = 'flex flex-wrap justify-end gap-3';
  dialog.append(prompt, buttons);
  return new Promise(resolve => {
    function finish(accepted: boolean) {
      dialog.close();
      dialog.remove();
      resolve(accepted);
    }
    for (const accepted of [false,true]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'rounded-md px-3 py-2 font-semibold ' + (accepted
        ? 'border border-red-300 text-red-800' : 'bg-accent text-white');
      button.textContent = accepted ? action : safe;
      button.onclick = () => finish(accepted);
      buttons.append(button);
    }
    dialog.oncancel = event => { event.preventDefault(); finish(false); };
    dialog.onkeydown = event => event.stopPropagation();
    document.body.append(dialog);
    dialog.showModal();
  });
}

export function useDraftProtection(dirty:boolean) {
  useEffect(()=>{
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {event.preventDefault(); event.returnValue = '';};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[dirty]);
}

export function reviewPending(root: ParentNode = document) {
  return !!root.querySelector('[data-review-dirty="true"]');
}

export function leaveReview(root: ParentNode = document, ask = askEditor) {
  if (root.querySelector('[data-recording="true"]')) return false;
  if (root.querySelector('[data-correspondence][data-review-dirty="true"]'))
    return ask('Discard the unsaved draft and any unrecorded details? Saved drafts and references will stay in the book.');
  const link = root.querySelector('[data-record-link][data-review-dirty="true"]');
  if (root.querySelector('[data-requirements][data-review-dirty="true"]'))
    return ask(link
      ? 'Discard the unsaved publisher requirements and record link? Attached files will stay in the project folder.'
      : 'Discard the unsaved publisher requirements? Saved requirements will stay in the book.');
  if (link)
    return ask('Discard the unsaved record link? Attached files will stay in the project folder.');
  return !reviewPending(root) || ask('Discard the unsaved review or production entry? Saved records will stay in the book.');
}

export function resumeEntry(trigger: HTMLElement) {
  const entry = trigger.closest('section')?.querySelector<HTMLElement>('fieldset[data-review-dirty]');
  if (!entry) return false;
  entry.querySelector<HTMLElement>('input:not(:disabled),button:not(:disabled)')?.focus();
  entry.scrollIntoView({block:'nearest'});
  return true;
}
